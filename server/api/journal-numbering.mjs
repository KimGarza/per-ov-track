import { journalSlots, numberJournalPages } from "./journal-pages.mjs";
import { equal } from "./sync-rules.mjs";

export async function setNextJournalPage(client, userId, next) {
  await client.query("UPDATE sync_accounts SET journal_next_page=$2 WHERE user_id=$1", [userId, next]);
}

async function* journalDays(client, userId) {
  const batchSize = 32;
  let after = "day:";
  while (true) {
    const { rows } = await client.query(
      `SELECT key,value FROM sync_documents
       WHERE user_id=$1 AND key LIKE 'day:%' AND key>$2
         AND (value ? 'diary' OR value ? 'diaryStyle')
       ORDER BY key LIMIT $3`,
      [userId, after, batchSize],
    );
    yield* rows;
    if (rows.length < batchSize) return;
    after = rows.at(-1).key;
  }
}

// The caller holds the account's sync lock. Backfill once in date order,
// keeping each legacy page number on its earliest saved occurrence.
export async function backfillJournalPages(client, userId, append) {
  let next = 1;
  for await (const { value } of journalDays(client, userId)) {
    for (const slot of journalSlots(value)) next = Math.max(next, slot + 1);
  }
  const claimed = new Set();
  const allocate = slot => {
    if (claimed.has(slot)) return next++;
    claimed.add(slot);
    return slot;
  };
  for await (const { key, value } of journalDays(client, userId)) {
    const numbered = numberJournalPages(value, null, allocate, equal);
    if (!equal(numbered, value)) await append(key, numbered);
  }
  await setNextJournalPage(client, userId, next);
}
