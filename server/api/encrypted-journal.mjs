import { isCalendarDate } from './reset-range.mjs';
import { journalLimits, journalSlots } from './journal-pages.mjs';
import { scrubSyncReceipts } from './sync-receipt-cleanup.mjs';
import { setNextJournalPage } from './journal-numbering.mjs';

const dayPattern = '(\\d{4}-\\d{2}-\\d{2})';
const slotPattern = '([1-9]\\d{0,3})';
const pagePattern = new RegExp(`^journal:${dayPattern}:${slotPattern}$`);
const historyPattern = new RegExp(`^journal-history:${dayPattern}:${slotPattern}:([a-zA-Z0-9-]{16,80})$`);
export const journalVault = 'journal-vault';

export function journalAddress(key) {
  const match = typeof key === 'string' && (pagePattern.exec(key) || historyPattern.exec(key));
  return match && isCalendarDate(match[1]) && Number(match[2]) <= journalLimits.lastPage
    ? { day: match[1], slot: Number(match[2]), history: match[3] } : null;
}

const isSealed = (value, limit) => typeof value === 'string' && value.length >= 40 &&
  value.length <= limit && value.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(value);
const keyId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/;
export function validSealedPage(value, limit = 220000) {
  return !!value && value.version === 1 && keyId.test(value.keyId) && isSealed(value.sealed, limit) &&
    Object.keys(value).every(field => ['version', 'keyId', 'sealed'].includes(field));
}
export function splitLegacyJournal(value) {
  if (!value) return null;
  const { diary, diaryStyle, ...other } = value;
  return Object.keys(other).some(key => !['date', 'confirmed', 'deleted'].includes(key) && other[key] != null)
    ? other : null;
}

export async function readVault(db, user) {
  const { rows: [row] } = await db.query(
    "SELECT value FROM sync_documents WHERE user_id=$1 AND key='journal-vault'", [user],
  );
  return row?.value;
}

const legacyKey = day => 'day:' + day;
const isOperationId = id => typeof id === 'string' && /^[a-zA-Z0-9-]{16,80}$/.test(id);

export async function readLegacyJournal(db, user, day) {
  if (!isCalendarDate(day)) return null;
  const [current, recovery] = await Promise.all([
    db.query('SELECT value,revision FROM sync_documents WHERE user_id=$1 AND key=$2', [user, legacyKey(day)]),
    db.query(`SELECT operation_id AS id, local_value AS local, remote_value AS remote
      FROM sync_recovery WHERE user_id=$1 AND key=$2
      AND (local_value ?| ARRAY['diary','diaryStyle'] OR remote_value ?| ARRAY['diary','diaryStyle'])
      ORDER BY operation_id LIMIT 1`, [user, legacyKey(day)]),
  ]);
  const row = current.rows[0];
  const archive = recovery.rows[0];
  return {
    revision: Number(row?.revision ?? 0),
    pages: row?.value && journalSlots(row.value).length
      ? { diary: row.value.diary, diaryStyle: row.value.diaryStyle } : null,
    archive: archive ? {
      id: archive.id,
      local: archive.local && { diary: archive.local.diary, diaryStyle: archive.local.diaryStyle },
      remote: archive.remote && { diary: archive.remote.diary, diaryStyle: archive.remote.diaryStyle },
    } : null,
  };
}

function verifiedPages(pages, expected, vault, limit) {
  return pages !== null && typeof pages === 'object' && !Array.isArray(pages) &&
    Object.keys(pages).length === expected.length && expected.every(slot =>
      validSealedPage(pages[slot], limit) && pages[slot].keyId === vault.keyId,
    );
}

// The caller holds the account's sync lock. Each migration step commits encrypted
// copies and removes the corresponding readable content in the same transaction.
export async function migrateLegacyJournal(db, user, input, generation, append) {
  const { day, archive, pages, revision } = input;
  if (!isCalendarDate(day) || (archive !== undefined && !isOperationId(archive))) return { status: 400 };
  if (generation !== input.generation) return { status: 409, error: 'RESET_GENERATION_CHANGED' };
  const vault = await readVault(db, user);
  if (!vault) return { status: 409, error: 'JOURNAL_SETUP_REQUIRED' };
  const current = await readLegacyJournal(db, user, day);
  if (archive !== undefined) {
    if (current.archive?.id !== archive) return { status: 409, error: 'JOURNAL_CHANGED' };
    const slots = [...new Set([...(current.archive.local ? journalSlots(current.archive.local) : []),
      ...(current.archive.remote ? journalSlots(current.archive.remote) : [])])];
    if (!verifiedPages(pages, slots, vault, 470000)) return { status: 400 };
    for (const slot of slots) await append(`journal-history:${day}:${slot}:${archive}`, pages[slot]);
    const { rows: [original] } = await db.query(`DELETE FROM sync_recovery
      WHERE user_id=$1 AND key=$2 AND operation_id=$3
      RETURNING created_at,local_value-ARRAY['diary','diaryStyle'] AS local_value,
        remote_value-ARRAY['diary','diaryStyle'] AS remote_value`, [user, legacyKey(day), archive]);
    if (original) {
      await db.query(`INSERT INTO sync_recovery(user_id, key, operation_id, created_at, local_value, remote_value)
        VALUES($1,$2,$3,$4,$5,$6)`, [user, legacyKey(day), archive, original.created_at,
        original.local_value, original.remote_value]);
    }
    return { status: 200 };
  }

  if (revision !== current.revision || current.archive) return { status: 409, error: 'JOURNAL_CHANGED' };
  const slots = current.pages ? journalSlots(current.pages) : [];
  if (!verifiedPages(pages, slots, vault)) return { status: 400 };
  for (const slot of slots) {
    const metadata = current.pages.diaryStyle?.bookPages?.[slot];
    if (!metadata?.number) return { status: 409, error: 'JOURNAL_NUMBER_UNAVAILABLE' };
    await append(`journal:${day}:${slot}`, {
      ...pages[slot], number: metadata.number, ...(metadata.modifiedAt && { modifiedAt: metadata.modifiedAt }),
    });
  }
  const key = legacyKey(day);
  const { rows: [legacy] } = await db.query(
    'SELECT value FROM sync_documents WHERE user_id=$1 AND key=$2', [user, key],
  );
  if (legacy?.value && ('diary' in legacy.value || 'diaryStyle' in legacy.value)) {
    await append(key, splitLegacyJournal(legacy.value));
  }
  await db.query(`UPDATE cycle_day_entries SET diary=NULL,diary_style=NULL
    WHERE user_id=$1 AND entry_date=$2::date`, [user, day]);
  await db.query(`UPDATE sync_changes SET value=value-ARRAY['diary','diaryStyle']
    WHERE user_id=$1 AND key=$2 AND value ?| ARRAY['diary','diaryStyle']`, [user, key]);
  await scrubSyncReceipts(db, user, [key], ['diary', 'diaryStyle']);
  return { status: 200 };
}

export async function eraseEncryptedPage(db, user, pageKey, append) {
  const { rows } = await db.query(
    'SELECT key FROM sync_documents WHERE user_id=$1 AND key LIKE $2 AND value IS NOT NULL',
    [user, pageKey.replace('journal:', 'journal-history:') + ':%'],
  );
  const keys = [pageKey, ...rows.map(({ key }) => key)];
  for (const { key } of rows) await append(key, null);
  await db.query('UPDATE sync_changes SET value=NULL WHERE user_id=$1 AND key=ANY($2::text[])', [user, keys]);
  await scrubSyncReceipts(db, user, keys);
}

export async function writeEncryptedJournal(db, user, input, state, append) {
  const { key, baseRevision } = input;
  let { value } = input;
  const address = journalAddress(key);
  if (!Number.isSafeInteger(baseRevision) || baseRevision < 0 ||
    !(value === null || validSealedPage(value))) return { status: 400 };
  if (input.generation !== Number(state.generation)) {
    return { status: 409, error: 'RESET_GENERATION_CHANGED' };
  }
  const { rows: [previous] } = await db.query(
    'SELECT value,revision FROM sync_documents WHERE user_id=$1 AND key=$2', [user, key],
  );
  const remote = { key, value: previous?.value ?? null, revision: Number(previous?.revision ?? 0) };
  if (remote.revision !== baseRevision) {
    return { status: 409, error: 'ENTRY_CONFLICT', remote };
  }
  const vault = await readVault(db, user);
  if (!vault || (value && value.keyId !== vault.keyId)) return { status: 409, error: 'JOURNAL_SETUP_REQUIRED' };
  const { rows: [legacy] } = await db.query(
    'SELECT value FROM sync_documents WHERE user_id=$1 AND key=$2', [user, legacyKey(address.day)],
  );
  if (legacy && journalSlots(legacy.value).includes(address.slot)) {
    return { status: 409, error: 'JOURNAL_MIGRATION_REQUIRED' };
  }
  if (value) {
    const next = Number(state.journal_next_page);
    let number = remote.value?.number;
    if (number == null) {
      const { rows } = await db.query(
        `SELECT 1 FROM sync_documents
          WHERE user_id=$1 AND (
            (key LIKE 'journal:%' AND value->'number' = to_jsonb($2::integer))
            OR (key LIKE 'day:%' AND jsonb_path_exists(
              value, '$.diaryStyle.bookPages.* ? (@.number == $number)', jsonb_build_object('number', $2::integer)
            ))
          ) LIMIT 1`,
        [user, address.slot],
      );
      number = rows.length ? next : address.slot;
      await setNextJournalPage(db, user, Math.max(next, number + 1));
    }
    value = { ...value, number, modifiedAt: new Date().toISOString() };
  } else {
    await eraseEncryptedPage(db, user, key, append);
  }
  return { status: 200, result: await append(key, value) };
}
