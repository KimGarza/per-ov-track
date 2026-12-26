import { lockAccountLifecycle } from './account-deletion.mjs';

export async function legacyCycleWritable(client, subject) {
  await lockAccountLifecycle(client, subject);
  const { rows } = await client.query(
    'SELECT 1 FROM sync_accounts s JOIN users u ON u.id=s.user_id WHERE u.cognito_sub=$1',
    [subject],
  );
  return !rows.length;
}

export async function legacyCycleWrite(db, subject, write) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    if (!await legacyCycleWritable(client, subject)) {
      await client.query('ROLLBACK');
      return null;
    }
    const result = await write(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
