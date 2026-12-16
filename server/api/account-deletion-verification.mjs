import { createHmac, randomBytes, randomInt } from 'node:crypto';
import { withinLimit } from './password-recovery.mjs';
import { lockAccountLifecycle } from './account-deletion.mjs';

function digest(secret, ...values) {
  if (!secret) throw new Error('Verification key unavailable');
  return createHmac('sha256', secret).update(JSON.stringify(['account-deletion', ...values])).digest('hex');
}

async function withVerificationLock(db, userId, work) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await lockAccountLifecycle(client, 'deletion-verification:' + userId);
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function emailDeletionCode({ db, secret, userId, binding, resolveEmail, send }) {
  const cooldownKey = digest(secret, 'send', userId);
  const deliveryKey = digest(secret, 'delivery', userId);
  const code = String(randomInt(100000000)).padStart(8, '0');
  const challenge = digest(secret, binding, code);
  const reservation = await withVerificationLock(db, userId, async client => {
    const cooldown = await withinLimit(client, cooldownKey, 1, 60);
    if (cooldown) return { retryAfterSeconds: cooldown };
    const limit = await withinLimit(client, deliveryKey, 3, 600);
    if (limit) {
      await client.query('DELETE FROM auth_recovery_limits WHERE key=$1', [cooldownKey]);
      return { retryAfterSeconds: limit };
    }
    const { rows: [previous] } = await client.query(
      'SELECT * FROM account_deletion_verification WHERE user_id=$1 FOR UPDATE', [userId],
    );
    await client.query(`
      INSERT INTO account_deletion_verification(user_id,session_binding,challenge_digest,expires_at)
      VALUES ($1,$2,$3,NOW()+INTERVAL '10 minutes')
      ON CONFLICT (user_id) DO UPDATE SET session_binding=$2,challenge_digest=$3,
        attempts=0,verified=false,expires_at=EXCLUDED.expires_at`, [userId, binding, challenge]);
    return { previous };
  });
  if (reservation.retryAfterSeconds) {
    return { status: 429, body: { retryAfterSeconds: reservation.retryAfterSeconds } };
  }

  const restorePreviousChallenge = () => withVerificationLock(db, userId, async client => {
    const { rowCount } = await client.query(
      'DELETE FROM account_deletion_verification WHERE user_id=$1 AND challenge_digest=$2 AND NOT verified',
      [userId, challenge],
    );
    if (!rowCount) return;
    const previous = reservation.previous;
    if (previous) await client.query(`
      INSERT INTO account_deletion_verification(user_id,session_binding,challenge_digest,attempts,verified,expires_at)
      VALUES ($1,$2,$3,$4,$5,$6)`,
    [userId, previous.session_binding, previous.challenge_digest, previous.attempts, previous.verified, previous.expires_at]);
    await client.query('DELETE FROM auth_recovery_limits WHERE key=$1', [cooldownKey]);
    await client.query('UPDATE auth_recovery_limits SET hits=GREATEST(hits-1,0) WHERE key=$1', [deliveryKey]);
  });

  try {
    const email = await resolveEmail();
    if (email) {
      await send({ email, code, deliver: true, purpose: 'delete-account' });
      return { status: 200, body: { sent: true } };
    }
  } catch (error) {
    await restorePreviousChallenge();
    throw error;
  }
  await restorePreviousChallenge();
  return { status: 409, body: { error: 'Verified email unavailable' } };
}

export async function verifyDeletionEmail({ db, secret, action, userId, session, code, resolveEmail, send }) {
  const binding = digest(secret, 'session', ...session);
  if (action === 'start') return emailDeletionCode({ db, secret, userId, binding, resolveEmail, send });

  if (typeof code !== 'string' || !/^\d{8}$/.test(code)) return { status: 400, body: { error: 'Invalid verification code' } };
  const grant = randomBytes(32).toString('base64url');
  const { rows } = await db.query(`
    UPDATE account_deletion_verification SET
      attempts=attempts+1, verified=(challenge_digest=$3),
      challenge_digest=CASE WHEN challenge_digest=$3 THEN $4 ELSE challenge_digest END,
      expires_at=CASE WHEN challenge_digest=$3 THEN NOW()+INTERVAL '10 minutes' ELSE expires_at END
    WHERE user_id=$1 AND session_binding=$2 AND NOT verified AND expires_at>NOW() AND attempts<5
    RETURNING verified`, [userId, binding, digest(secret, binding, code), digest(secret, binding, grant)]);
  return rows[0]?.verified
    ? { status: 200, body: { grant } }
    : { status: 400, body: { error: 'Invalid verification code' } };
}

export async function consumeDeletionGrant(db, { secret, session, grant, accountSubject }) {
  const binding = digest(secret, 'session', ...session);
  const { rowCount } = await db.query(`
    DELETE FROM account_deletion_verification v USING users u
    WHERE u.cognito_sub=$1 AND v.user_id=u.id AND v.session_binding=$2
      AND v.challenge_digest=$3 AND v.verified AND v.expires_at>NOW()`,
  [accountSubject, binding, digest(secret, binding, grant)]);
  return rowCount === 1;
}
