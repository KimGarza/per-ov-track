// Provisioning and deletion use the same transaction lock, even before a user row exists.
export async function lockAccountLifecycle(client, sub) {
  await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 20261203))', [sub]);
}

export async function hasDeletionRecord(client, sub) {
  const { rows } = await client.query(
    'SELECT 1 FROM account_deletions WHERE cognito_sub=$1',
    [sub],
  );
  return rows.length > 0;
}

// A durable intent survives Cognito/network failures and DB commit failures.
export async function requestDeletion(db, sub) {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    await lockAccountLifecycle(c, sub);
    await c.query(
      "UPDATE users SET account_status='disabled' WHERE cognito_sub=$1",
      [sub],
    );
    await c.query(
      'INSERT INTO account_deletions(cognito_sub) VALUES($1) ON CONFLICT DO NOTHING',
      [sub],
    );
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
export async function claimPendingDeletion(db) {
  const { rows } = await db.query(
    `UPDATE account_deletions SET retry_at=NOW()+INTERVAL '5 minutes'
     WHERE cognito_sub=(
       SELECT cognito_sub FROM account_deletions
       WHERE completed_at IS NULL AND retry_at<=NOW()
       ORDER BY retry_at,requested_at,cognito_sub LIMIT 1 FOR UPDATE SKIP LOCKED
     ) RETURNING cognito_sub`,
  );
  return rows[0]?.cognito_sub;
}

export async function finishDeletion(db, sub, deleteIdentity) {
  const job = (
    await db.query(
      'SELECT cognito_sub FROM account_deletions WHERE cognito_sub=$1 AND completed_at IS NULL',
      [sub],
    )
  ).rows[0];
  if (!job) return;
  await deleteIdentity(sub);
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    await lockAccountLifecycle(c, sub);
    await c.query('DELETE FROM support_messages WHERE cognito_sub=$1', [sub]);
    await c.query('DELETE FROM users WHERE cognito_sub=$1', [sub]);
    // Block still-valid gateway JWTs from provisioning the deleted identity again.
    await c.query(
      'UPDATE account_deletions SET completed_at=NOW() WHERE cognito_sub=$1 AND completed_at IS NULL',
      [sub],
    );
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
