// Bound replay history while preserving current documents and reset metadata.
export async function compactSync(db) {
  const c = await db.connect();
  try {
    await c.query("BEGIN");
    const account = (
      await c.query(
        `SELECT user_id FROM sync_accounts a WHERE EXISTS(SELECT 1 FROM sync_changes x WHERE x.user_id=a.user_id AND x.created_at<NOW()-INTERVAL '90 days') OR EXISTS(SELECT 1 FROM sync_receipts r WHERE r.user_id=a.user_id AND r.created_at<NOW()-INTERVAL '90 days') OR EXISTS(SELECT 1 FROM sync_recovery b WHERE b.user_id=a.user_id AND b.created_at<NOW()-INTERVAL '90 days') LIMIT 1 FOR UPDATE SKIP LOCKED`,
      )
    ).rows[0];
    if (!account) {
      await c.query("COMMIT");
      return;
    }
    const uid = account.user_id;
    const deleted = await c.query(
      `DELETE FROM sync_changes WHERE user_id=$1 AND revision IN (SELECT revision FROM sync_changes WHERE user_id=$1 AND created_at<NOW()-INTERVAL '90 days' ORDER BY revision LIMIT 5000) RETURNING revision`,
      [uid],
    );
    if (deleted.rows.length)
      await c.query(
        "UPDATE sync_accounts SET floor_revision=GREATEST(floor_revision,$2) WHERE user_id=$1",
        [uid, Math.max(...deleted.rows.map((r) => Number(r.revision)))],
      );
    await c.query(
      "DELETE FROM sync_receipts WHERE user_id=$1 AND created_at<NOW()-INTERVAL '90 days'",
      [uid],
    );
    await c.query(
      "DELETE FROM sync_recovery WHERE user_id=$1 AND created_at<NOW()-INTERVAL '90 days'",
      [uid],
    );
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
