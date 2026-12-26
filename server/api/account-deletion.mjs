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

async function transaction(db, work) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function requestDeletion(db, sub, username = null, { reopenCompleted = false, authorize, queueBilling = false } = {}) {
  return transaction(db, async (client) => {
    const { rows: [identity] } = await client.query(
      `SELECT u.cognito_sub FROM user_identities i JOIN users u ON u.id=i.user_id
       WHERE i.provider='cognito' AND i.provider_subject=$1`,
      [sub],
    );
    const accountSub = identity?.cognito_sub ?? sub;
    await lockAccountLifecycle(client, accountSub);
    if (!reopenCompleted && await hasDeletionRecord(client, sub)) {
      if (username) await client.query(
        'UPDATE account_deletions SET cognito_username=$2 WHERE cognito_sub=$1 AND completed_at IS NULL AND cognito_username IS NULL',
        [sub, username],
      );
      return;
    }

    if (authorize && !await authorize(client, accountSub)) return false;
    const { rows } = await client.query(
      `SELECT i.provider_subject,i.cognito_username FROM users u JOIN user_identities i ON i.user_id=u.id
       WHERE u.cognito_sub=$1 AND i.provider='cognito' ORDER BY i.provider_subject`,
      [accountSub],
    );
    const subjects = [...new Set([accountSub, sub, ...rows.map(row => row.provider_subject)])];
    const usernames = new Map(rows.map(row => [row.provider_subject, row.cognito_username]));
    if (username) usernames.set(sub, username);
    if (queueBilling) await client.query(
      `INSERT INTO billing_deletion_jobs(billing_id)
       SELECT billing_id FROM users WHERE cognito_sub=$1 ON CONFLICT DO NOTHING`, [accountSub]);
    await client.query(
      "UPDATE users SET account_status='disabled' WHERE cognito_sub=$1",
      [accountSub],
    );
    await client.query(
      `INSERT INTO account_deletions(cognito_sub,account_sub,cognito_username)
       SELECT subject,$1,username FROM unnest($2::text[],$3::text[]) AS subjects(subject,username)
       ON CONFLICT(cognito_sub) DO UPDATE SET
         completed_at=NULL, account_sub=EXCLUDED.account_sub, cognito_username=EXCLUDED.cognito_username,
         requested_at=NOW(), retry_at=NOW()
       WHERE $4 AND account_deletions.completed_at IS NOT NULL`,
      [accountSub, subjects, subjects.map(subject => usernames.get(subject) ?? null), reopenCompleted],
    );
    return true;
  });
}

export async function claimPendingDeletion(db, sub = null) {
  const { rows } = await db.query(
    `UPDATE account_deletions SET retry_at=NOW()+INTERVAL '5 minutes'
     WHERE cognito_sub=(
       SELECT cognito_sub FROM account_deletions
       WHERE completed_at IS NULL AND retry_at<=NOW()
         AND (account_sub IS NULL OR account_sub=cognito_sub)
         AND ($1::text IS NULL OR cognito_sub=(
           SELECT COALESCE(account_sub,cognito_sub) FROM account_deletions WHERE cognito_sub=$1
         ))
       ORDER BY retry_at,requested_at,cognito_sub LIMIT 1 FOR UPDATE SKIP LOCKED
     ) RETURNING cognito_sub`, [sub],
  );
  return rows[0]?.cognito_sub;
}

export async function finishDeletion(db, sub, deleteIdentity) {
  const claimed = await claimPendingDeletion(db, sub);
  if (!claimed) return false;
  try {
    await finishClaimedDeletion(db, claimed, deleteIdentity);
    return true;
  } catch (error) {
    // A user-initiated retry can reclaim the job once this attempt has ended.
    await db.query('UPDATE account_deletions SET retry_at=NOW() WHERE cognito_sub=$1 AND completed_at IS NULL', [claimed]).catch(() => {});
    throw error;
  }
}

export async function finishClaimedDeletion(db, sub, deleteIdentity) {
  const { rows: [job] } = await db.query(
    'SELECT COALESCE(account_sub,cognito_sub) AS account_sub FROM account_deletions WHERE cognito_sub=$1 AND completed_at IS NULL',
    [sub],
  );
  if (!job) return;
  const { account_sub: accountSub } = job;
  const { rows } = await db.query(
    `SELECT cognito_sub,cognito_username FROM account_deletions
     WHERE (cognito_sub=$1 OR account_sub=$1) AND completed_at IS NULL ORDER BY cognito_sub`,
    [accountSub],
  );
  const subjects = rows.map(row => row.cognito_sub);
  for (const identity of rows) {
    try {
      await deleteIdentity(identity.cognito_sub, identity.cognito_username);
    } catch (error) {
      if (error.name !== 'UserNotFoundException') throw error;
    }
  }

  await transaction(db, async (client) => {
    await lockAccountLifecycle(client, accountSub);
    await client.query('DELETE FROM support_messages WHERE cognito_sub=ANY($1::text[])', [subjects]);
    await client.query('DELETE FROM api_smoke_tests WHERE user_id=ANY($1::text[])', [subjects]);
    await client.query('DELETE FROM auth_password_resets WHERE subject=ANY($1::text[])', [subjects]);
    await client.query('DELETE FROM auth_password_reset_cutoffs WHERE cognito_sub=ANY($1::text[])', [subjects]);
    // Foreign keys remove cycle data, preferences, sync state, identities and
    // account subscription access. Email-keyed trial history remains independent.
    await client.query('DELETE FROM users WHERE cognito_sub=$1', [accountSub]);
    await client.query(
      'UPDATE account_deletions SET completed_at=NOW(), cognito_username=NULL, account_sub=NULL WHERE cognito_sub=ANY($1::text[]) AND completed_at IS NULL',
      [subjects],
    );
  });
}

// The billing job is created in the same transaction as account disablement,
// but runs independently so a store outage never blocks data erasure.
export async function processBillingDeletion(db, cancel, billingId) {
  const { rows } = await db.query(`
    UPDATE billing_deletion_jobs SET retry_at=NOW()+INTERVAL '5 minutes'
    WHERE billing_id=(SELECT billing_id FROM billing_deletion_jobs
      WHERE retry_at<=NOW() AND ($1::text IS NULL OR billing_id=$1)
      ORDER BY retry_at,requested_at LIMIT 1 FOR UPDATE SKIP LOCKED)
    RETURNING billing_id`, [billingId ?? null]);
  const job = rows[0];
  if (!job) return false;
  const result = await cancel(job.billing_id);
  if (result?.completed !== true) throw new Error('Billing deletion pending');
  await db.query('DELETE FROM billing_deletion_jobs WHERE billing_id=$1', [job.billing_id]);
  return true;
}
