import { boundedPage, PAGE_ROWS } from './response-page.mjs';
import { isCalendarDate } from './reset-range.mjs';

const sectionBytes = 1024 * 1024;
const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i;

function readCursor(encoded) {
  if (encoded === undefined) return { documents: '', legacy: '', support: '' };
  if (typeof encoded !== 'string' || !/^[a-zA-Z0-9_-]{1,512}$/.test(encoded)) return null;
  try {
    const { documents, legacy, support } = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (documents !== null && (typeof documents !== 'string' || documents.length > 128)) return null;
    if (legacy !== null && legacy !== '' && !isCalendarDate(legacy)) return null;
    if (support !== null && support !== '' && (
      !Array.isArray(support) || support.length !== 2 ||
      typeof support[0] !== 'string' || support[0].length > 40 || !Number.isFinite(Date.parse(support[0])) ||
      typeof support[1] !== 'string' || !uuid.test(support[1])
    )) return null;
    return { documents, legacy, support };
  } catch { return null; }
}

export async function exportAccountPage(db, sub, encodedCursor) {
  const cursor = readCursor(encodedCursor);
  if (!cursor) return { status: 400, body: { error: 'Invalid export cursor' } };
  // Pages reflect current data. Each individual page uses one consistent snapshot.
  const client = await db.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const page = await readAccountPage(client, sub, cursor);
    await client.query('COMMIT');
    return page;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

async function readAccountPage(db, sub, cursor) {
  const account = (await db.query(
    'SELECT id,email,display_name,avatar,created_at FROM users WHERE cognito_sub=$1', [sub],
  )).rows[0];
  if (!account) return { status: 404, body: { error: 'Account not initialized' } };

  async function section(start, sql, values, getCursor, stripCursor = row => row) {
    if (start === null) return { items: [], next: null };
    const { rows } = await db.query(sql, [...values, PAGE_ROWS + 1]);
    const page = boundedPage(rows, sectionBytes);
    return { items: page.items.map(stripCursor), next: page.more ? getCursor(page.items.at(-1)) : null };
  }

  const documents = await section(cursor.documents,
    'SELECT key,value,revision FROM sync_documents WHERE user_id=$1 AND key>$2 ORDER BY key LIMIT $3',
    [account.id, cursor.documents], row => row.key);
  const legacy = await section(cursor.legacy,
    `SELECT entry_date,kind,confirmed,flow,cervical_mucus,mood,symptoms,notes,diary,diary_style,reflection,
      to_char(entry_date,'YYYY-MM-DD') AS cursor_date
     FROM cycle_day_entries WHERE user_id=$1 AND deleted_at IS NULL AND ($2::date IS NULL OR entry_date>$2)
     ORDER BY entry_date LIMIT $3`,
    [account.id, cursor.legacy || null], row => row.cursor_date, ({ cursor_date, ...row }) => row);
  const supportStart = Array.isArray(cursor.support) ? cursor.support : [null, null];
  const support = await section(cursor.support,
    `SELECT category,message,reply_email,status,created_at,created_at::text AS cursor_time,id
     FROM support_messages WHERE cognito_sub=$1
      AND ($2::timestamptz IS NULL OR (created_at,id)>($2::timestamptz,$3::uuid))
     ORDER BY created_at,id LIMIT $4`,
    [sub, ...supportStart], row => [row.cursor_time, row.id], ({ cursor_time, id, ...row }) => row);

  const { id, ...accountInfo } = account;
  const cycleProfile = (await db.query(
    `SELECT last_period_start,last_ovulation_date,pregnancy_intent,cycle_length_days,period_length_days,
      ovulation_day,prediction_start,use_custom_lengths,predictions_enabled FROM cycle_profiles WHERE user_id=$1`, [id],
  )).rows[0] ?? null;
  const preferences = (await db.query('SELECT theme FROM user_preferences WHERE user_id=$1', [id])).rows[0] ?? null;
  const next = { documents: documents.next, legacy: legacy.next, support: support.next };
  return {
    status: 200,
    body: {
      exportedAt: new Date().toISOString(),
      documents: documents.items,
      legacyRecords: legacy.items,
      account: accountInfo,
      cycleProfile,
      preferences,
      supportRequests: support.items,
      nextCursor: Object.values(next).every(value => value === null)
        ? null : Buffer.from(JSON.stringify(next)).toString('base64url'),
    },
  };
}
