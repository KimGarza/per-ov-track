import { createHmac, randomBytes, randomInt } from 'node:crypto';
import { withinLimit } from './password-recovery.mjs';

function digest(secret, ...values) {
  if (!secret) throw new Error('Verification key unavailable');
  return createHmac('sha256', secret).update(JSON.stringify(['account-deletion', ...values])).digest('hex');
}

export async function verifyDeletionEmail({ db, secret, action, userId, session, code, resolveEmail, send }) {
  const binding = digest(secret, 'session', ...session);
  if (action === 'start') {
    const retryAfterSeconds = await withinLimit(db, digest(secret, 'send', userId), 1, 60) ||
      await withinLimit(db, digest(secret, 'delivery', userId), 3, 600);
    if (retryAfterSeconds) return { status: 429, body: { retryAfterSeconds } };
    const email = await resolveEmail();
    if (!email) return { status: 409, body: { error: 'Verified email unavailable' } };
    const newCode = String(randomInt(100000000)).padStart(8, '0');
    const challenge = digest(secret, binding, newCode);
    await db.query(`
      INSERT INTO account_deletion_verification(user_id,session_binding,challenge_digest,expires_at)
      VALUES ($1,$2,$3,NOW()+INTERVAL '10 minutes')
      ON CONFLICT (user_id) DO UPDATE SET session_binding=$2,challenge_digest=$3,
        attempts=0,verified=false,expires_at=EXCLUDED.expires_at`, [userId, binding, challenge]);
    try {
      await send({ email, code: newCode, deliver: true, purpose: 'delete-account' });
    } catch (error) {
      await db.query('DELETE FROM account_deletion_verification WHERE user_id=$1 AND challenge_digest=$2', [userId, challenge]);
      throw error;
    }
    return { status: 200, body: { sent: true } };
  }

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
