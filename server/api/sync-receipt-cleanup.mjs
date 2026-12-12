// Preserve receipt IDs, revisions and batch result order so retries can still
// acknowledge their original operations without returning cleared data.
export async function scrubSyncReceipts(db, userId, keys) {
  await db.query(
    `UPDATE sync_receipts
     SET result=jsonb_set(result,'{value}','null'::jsonb)
     WHERE user_id=$1 AND result->>'key'=ANY($2::text[])`,
    [userId, keys],
  );
  await db.query(
    `UPDATE sync_receipts AS receipt
     SET result=jsonb_set(receipt.result,'{results}',(
       SELECT jsonb_agg(
         CASE WHEN item->>'key'=ANY($2::text[]) THEN jsonb_set(item,'{value}','null'::jsonb) ELSE item END
         ORDER BY position
       )
       FROM jsonb_array_elements(receipt.result->'results') WITH ORDINALITY AS items(item,position)
     ))
     WHERE user_id=$1 AND jsonb_typeof(receipt.result->'results')='array'
       AND EXISTS (
         SELECT 1 FROM jsonb_array_elements(receipt.result->'results') AS items(item)
         WHERE item->>'key'=ANY($2::text[]) AND item->'value'<>'null'::jsonb
       )`,
    [userId, keys],
  );
}
