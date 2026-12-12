-- Older reset/delete writes scrubbed direct receipts but missed grouped replies.
-- Revision comparisons protect new saves made after a clear.
WITH batch_items AS MATERIALIZED (
  SELECT r.user_id, r.operation_id, items.item, items.position
  FROM sync_receipts r
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(r.result->'results')='array' THEN r.result->'results' ELSE '[]'::jsonb END
  ) WITH ORDINALITY AS items(item,position)
  WHERE r.result @> '{"batch":true}'::jsonb
), checked AS (
  SELECT i.*,
    i.item->'value'<>'null'::jsonb AND i.item->>'key' IS NOT NULL AND (
      EXISTS (
        SELECT 1 FROM sync_changes c
        WHERE c.user_id=i.user_id AND c.key=i.item->>'key'
          AND (c.value IS NULL OR c.value='null'::jsonb) AND c.revision>=(i.item->>'revision')::bigint
      ) OR EXISTS (
        SELECT 1 FROM sync_documents d
        WHERE d.user_id=i.user_id AND d.key=i.item->>'key'
          AND (d.value IS NULL OR d.value='null'::jsonb) AND d.revision>=(i.item->>'revision')::bigint
      ) OR EXISTS (
        SELECT 1 FROM sync_resets z
        WHERE z.user_id=i.user_id AND z.revision>(i.item->>'revision')::bigint
          AND (
            (z.from_date IS NULL AND (i.item->>'key'='settings' OR i.item->>'key' LIKE 'day:%'))
            OR (i.item->>'key' LIKE 'day:%' AND substring(i.item->>'key' from 5) BETWEEN z.from_date AND z.through_date)
          )
      )
    ) AS scrub
  FROM batch_items i
), repaired AS (
  SELECT user_id, operation_id, jsonb_agg(
    CASE WHEN scrub THEN jsonb_set(item,'{value}','null'::jsonb) ELSE item END
    ORDER BY position
  ) AS items
  FROM checked GROUP BY user_id, operation_id HAVING bool_or(scrub)
)
UPDATE sync_receipts r SET result=jsonb_set(r.result,'{results}',repaired.items)
FROM repaired WHERE r.user_id=repaired.user_id AND r.operation_id=repaired.operation_id;
