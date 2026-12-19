import { journalAddress, journalVault, readVault, validSealedPage } from "./encrypted-journal.mjs";
import { scrubSyncReceipts } from "./sync-receipt-cleanup.mjs";

const conflict = { status: 409, body: { error: "JOURNAL_CHANGED" } };
const invalid = { status: 400, body: { error: "INVALID_VAULT" } };
const ok = body => ({ status: 200, body });
const uuid = v => typeof v === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
const wrapped = v => typeof v === "string" && /^[a-zA-Z0-9+/]{80}$/.test(v);

export function validDeviceVault(v, prior) {
  if (v?.version !== 1 || v.scheme !== "device-v2" || !uuid(v.keyId) || !uuid(v.revision) ||
      v.kdf !== "argon2id-64m-t3-p4" || typeof v.salt !== "string" || !/^[a-f0-9]{32}$/.test(v.salt) ||
      !wrapped(v.check) || typeof v.acknowledgedAt !== "string" || v.acknowledgedAt.length !== 24 ||
      !Number.isFinite(Date.parse(v.acknowledgedAt)) || !wrapped(v.wrapped) || !wrapped(v.passwordBox) || v.acknowledged !== 1 ||
      Object.keys(v).some(k => !["version","scheme","revision","keyId","salt","kdf","wrapped","passwordBox",
        "acknowledged","acknowledgedAt","check","previousId","previousBox"].includes(k))) return false;
  if (!prior) return v.previousId === undefined && v.previousBox === undefined;
  if (prior.scheme === "device-v2") {
    return v.keyId === prior.keyId && v.revision !== prior.revision &&
      v.previousId === prior.previousId && v.previousBox === prior.previousBox;
  }
  return v.keyId !== prior.keyId && v.previousId === prior.keyId && wrapped(v.previousBox);
}

// handleUnifiedSync holds the account row lock throughout this transaction.
export async function updateDeviceVault(db, user, input, append) {
  const current = await readVault(db, user);
  if (input.action === "journal-status") return ok({ vault: current ?? null });
  if (input.expected !== (current?.revision ?? current?.keyId ?? null)) return conflict;
  if (input.action === "journal-next") {
    if (!current?.previousId) return ok({ item: null });
    const { rows } = await db.query(
      `SELECT key,revision,value FROM sync_documents WHERE user_id=$1
       AND (key LIKE 'journal:%' OR key LIKE 'journal-history:%')
       AND value->>'keyId'=$2 ORDER BY key LIMIT 1`, [user, current.previousId]);
    return ok({ item: rows[0] ?? null });
  }
  if (input.action === "journal-install") {
    if (!validDeviceVault(input.vault, current)) return invalid;
    await db.query("UPDATE sync_changes SET value=NULL WHERE user_id=$1 AND key=$2", [user, journalVault]);
    await append(journalVault, input.vault);
    return ok({ vault: input.vault });
  }
  if (current?.scheme !== "device-v2" || !journalAddress(input.name) ||
      !validSealedPage(input.page, 1000000) || input.page.keyId !== current.keyId) return invalid;
  const { rows: [row] } = await db.query(
    "SELECT revision,value FROM sync_documents WHERE user_id=$1 AND key=$2", [user, input.name]);
  if (!row?.value || Number(row.revision) !== input.revision || row.value.keyId !== current.previousId) return conflict;
  const { number, modifiedAt } = row.value;
  await db.query("UPDATE sync_changes SET value=NULL WHERE user_id=$1 AND key=$2", [user, input.name]);
  await scrubSyncReceipts(db, user, [input.name]);
  await append(input.name, { ...input.page, number, modifiedAt });
  return ok({ saved: true });
}
