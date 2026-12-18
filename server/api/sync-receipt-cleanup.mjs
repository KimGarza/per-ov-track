// Preserve receipt IDs, revisions and batch result order after erasing obsolete values.
export async function scrubSyncReceipts(db, userId, keys, fields = null) {
  await db.query(
    `UPDATE sync_receipts
     SET result=jsonb_set(result,'{value}',CASE WHEN $3::text[] IS NULL THEN 'null'::jsonb
       WHEN jsonb_typeof(result->'value')='object' THEN (result->'value')-$3 ELSE result->'value' END)
     WHERE user_id=$1 AND result->>'key'=ANY($2::text[])`,
    [userId, keys, fields],
  );
  await db.query(
    `UPDATE sync_receipts AS receipt
     SET result=jsonb_set(receipt.result,'{results}',(
       SELECT jsonb_agg(
         CASE WHEN item->>'key'=ANY($2::text[]) THEN jsonb_set(item,'{value}',
           CASE WHEN $3::text[] IS NULL THEN 'null'::jsonb
             WHEN jsonb_typeof(item->'value')='object' THEN (item->'value')-$3 ELSE item->'value' END)
         ELSE item END
         ORDER BY position
       )
       FROM jsonb_array_elements(receipt.result->'results') WITH ORDINALITY AS items(item,position)
     ))
     WHERE user_id=$1 AND jsonb_typeof(receipt.result->'results')='array'
       AND EXISTS (
         SELECT 1 FROM jsonb_array_elements(receipt.result->'results') AS items(item)
         WHERE item->>'key'=ANY($2::text[]) AND item->'value'<>'null'::jsonb
       )`,
    [userId, keys, fields],
  );
}
