// A durable intent survives Cognito/network failures and DB commit failures.
export async function requestDeletion(db, sub) {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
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
export async function finishDeletion(db, sub, deleteIdentity) {
  const job = (
    await db.query(
      'SELECT cognito_sub FROM account_deletions WHERE cognito_sub=$1',
      [sub],
    )
  ).rows[0];
  if (!job) return;
  await deleteIdentity(sub);
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    await c.query('DELETE FROM support_messages WHERE cognito_sub=$1', [sub]);
    await c.query('DELETE FROM users WHERE cognito_sub=$1', [sub]);
    await c.query('DELETE FROM account_deletions WHERE cognito_sub=$1', [sub]);
    await c.query('COMMIT');
  } catch (e) {
    await c.query('ROLLBACK');
    throw e;
  } finally {
    c.release();
  }
}
