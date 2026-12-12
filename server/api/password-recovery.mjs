import { createHmac, randomBytes, randomInt } from 'node:crypto';
import { hasDeletionRecord, lockAccountLifecycle } from './account-deletion.mjs';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const resetMessage = 'That code is incorrect, expired, or already used. Request a new code if needed.';
const digest = (secret, kind, value) =>
  createHmac('sha256', secret).update(JSON.stringify([kind, value])).digest('hex');
const deny = () => ({ status: 400, body: { error: resetMessage } });
const success = (body) => ({ status: 200, body });
const limited = () => ({ status: 429, body: { error: 'Too many requests. Please try again later.' } });

export const validNewPassword = (password) =>
  typeof password === 'string' && password.length >= 8 && password.length <= 256 &&
  /[A-Z]/.test(password) && /[a-z]/.test(password) && /[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password);

async function withinLimit(db, key, maximum, seconds) {
  const { rows } = await db.query(
    `INSERT INTO auth_recovery_limits(key,hits,expires_at)
     VALUES($1,1,NOW()+$3::integer*INTERVAL '1 second')
     ON CONFLICT(key) DO UPDATE SET
       hits=CASE WHEN auth_recovery_limits.expires_at<=NOW() THEN 1 ELSE auth_recovery_limits.hits+1 END,
       expires_at=CASE WHEN auth_recovery_limits.expires_at<=NOW() THEN EXCLUDED.expires_at ELSE auth_recovery_limits.expires_at END
     WHERE auth_recovery_limits.expires_at<=NOW() OR auth_recovery_limits.hits<$2
     RETURNING hits`, [key, maximum, seconds],
  );
  return rows.length > 0;
}

export async function cleanPasswordRecovery(db) {
  await db.query('DELETE FROM auth_password_resets WHERE expires_at<=NOW()');
  await db.query('DELETE FROM auth_recovery_limits WHERE expires_at<=NOW()');
  // An old Lambda invocation can still finish during a rolling deployment.
  await db.query("UPDATE auth_password_reset_cutoffs SET reset_at=clock_timestamp()+INTERVAL '1 minute' WHERE reset_at='infinity'");
  // Outlive the 30-day refresh window and any ID token issued at its end.
  await db.query("DELETE FROM auth_password_reset_cutoffs WHERE reset_at<=NOW()-INTERVAL '31 days'");
}

export async function handlePasswordRecovery({ action, body, ip, db, secret, lookup, send, setPassword }) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('Recovery key unavailable');
  if (!await withinLimit(db, digest(secret, `ip:${action}`, ip), action === 'start' ? 12 : 40, 600))
    return limited();

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (email.length > 254 || !emailPattern.test(email))
    return { status: 400, body: { error: 'Enter a valid email address.' } };
  const emailKey = digest(secret, 'email', email);
  const purpose = body.purpose === 'signup' ? 'signup' : 'reset';
  if (action === 'complete') {
    if (typeof body.grant !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.grant)) return deny();
    const password = body.password;
    if (!validNewPassword(password))
      return { status: 422, body: { error: 'Your password does not meet the requirements.' } };

    const client = await db.connect();
    try {
      await client.query('BEGIN');
      const findReset = (lock = false) => client.query(
        `SELECT r.email_key,r.username,r.subject,COALESCE(u.cognito_sub,r.subject) AS account_sub
         FROM auth_password_resets r
         LEFT JOIN user_identities i ON i.provider='cognito' AND i.provider_subject=r.subject
         LEFT JOIN users u ON u.id=i.user_id
         WHERE r.grant_digest=$1 AND r.email_key=$2 AND r.purpose=$3 AND r.expires_at>NOW()${lock ? ' FOR UPDATE OF r' : ''}`,
        [digest(secret, 'grant', body.grant), emailKey, purpose],
      );
      const { rows: [candidate] } = await findReset();
      if (!candidate) {
        await client.query('ROLLBACK');
        return deny();
      }
      await lockAccountLifecycle(client, candidate.account_sub);
      const lockedReset = async () => {
        const { rows: [reset] } = await findReset(true);
        if (!reset || reset.subject !== candidate.subject || reset.account_sub !== candidate.account_sub ||
            await hasDeletionRecord(client, reset.subject) || await hasDeletionRecord(client, reset.account_sub)) return null;
        return reset;
      };
      let reset = await lockedReset();
      if (!reset) {
        await client.query('ROLLBACK');
        return deny();
      }
      if (purpose === 'reset') {
        // The cutoff must survive an API crash and cover the external Lambda's
        // execution window. Later sign-ins are accepted even after an interruption.
        await client.query(
          `INSERT INTO auth_password_reset_cutoffs(cognito_sub,reset_at)
           VALUES($1,clock_timestamp()+INTERVAL '1 minute')
           ON CONFLICT(cognito_sub) DO UPDATE SET reset_at=GREATEST(auth_password_reset_cutoffs.reset_at,EXCLUDED.reset_at)`,
          [candidate.account_sub],
        );
        await client.query('COMMIT');
        await client.query('BEGIN');
        await lockAccountLifecycle(client, candidate.account_sub);
        reset = await lockedReset();
        if (!reset) {
          await client.query('ROLLBACK');
          return deny();
        }
      }
      const result = await setPassword(reset.username, reset.subject, email, password, purpose);
      // A definite response ends the temporary block. A thrown error leaves
      // the bounded cutoff in place, preserving revocation of earlier sessions.
      if (purpose === 'reset') {
        await client.query(
          'UPDATE auth_password_reset_cutoffs SET reset_at=clock_timestamp() WHERE cognito_sub=$1',
          [reset.account_sub],
        );
      }
      if (!result.updated) {
        await client.query('COMMIT');
        return result.invalidPassword
          ? { status: 422, body: { error: 'Choose a different password that meets the requirements.' } }
          : deny();
      }
      await client.query('DELETE FROM auth_password_resets WHERE email_key=$1', [reset.email_key]);
      await client.query('COMMIT');
      return success({ updated: true });
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  if (action === 'start') {
    const activeGrant = async () => {
      const { rows } = await db.query(
        `SELECT GREATEST(1, CEIL(EXTRACT(EPOCH FROM (expires_at - clock_timestamp()))))::int AS "retryAfterSeconds"
         FROM auth_password_resets
         WHERE email_key=$1 AND grant_digest IS NOT NULL AND expires_at>clock_timestamp()`,
        [emailKey],
      );
      return rows[0] && success({ requested: false, retryAfterSeconds: rows[0].retryAfterSeconds });
    };
    const grantInProgress = await activeGrant();
    if (grantInProgress) return grantInProgress;
    if (!await withinLimit(db, digest(secret, 'cooldown', email), 1, 60) ||
        !await withinLimit(db, digest(secret, 'request', email), 3, 600)) return limited();
    const identity = await lookup(email, purpose);
    if (!identity) return success({ requested: false });
    const code = String(randomInt(0, 100_000_000)).padStart(8, '0');
    const codeDigest = digest(secret, 'code', [emailKey, code]);
    const { rows } = await db.query(
      `INSERT INTO auth_password_resets(email_key,username,subject,code_digest,expires_at,purpose)
       VALUES($1,$2,$3,$4,NOW()+INTERVAL '10 minutes',$5)
       ON CONFLICT(email_key) DO UPDATE SET username=EXCLUDED.username,subject=EXCLUDED.subject,
         code_digest=EXCLUDED.code_digest,purpose=EXCLUDED.purpose,grant_digest=NULL,attempts=0,expires_at=EXCLUDED.expires_at
       WHERE auth_password_resets.grant_digest IS NULL OR auth_password_resets.expires_at<=NOW()
       RETURNING 1`,
      [emailKey, identity.username, identity.sub, codeDigest, purpose],
    );
    if (!rows.length) return (await activeGrant()) ?? limited();
    try {
      await send({ email, code, deliver: true, purpose });
    } catch (error) {
      await db.query(
        'DELETE FROM auth_password_resets WHERE email_key=$1 AND code_digest=$2 AND grant_digest IS NULL',
        [emailKey, codeDigest],
      );
      throw error;
    }
    return success({ requested: true });
  }

  if (typeof body.code !== 'string' || !/^\d{8}$/.test(body.code)) return deny();
  const grant = randomBytes(32).toString('base64url');
  const codeDigest = digest(secret, 'code', [emailKey, body.code]);
  const { rows: [result] } = await db.query(
    `UPDATE auth_password_resets SET
       attempts=attempts+1,
       grant_digest=CASE WHEN code_digest=$2 AND subject IS NOT NULL THEN $3 ELSE NULL END,
       expires_at=CASE WHEN code_digest=$2 AND subject IS NOT NULL THEN NOW()+INTERVAL '10 minutes' ELSE expires_at END
     WHERE email_key=$1 AND purpose=$4 AND expires_at>NOW() AND attempts<5 AND grant_digest IS NULL
     RETURNING grant_digest`, [emailKey, codeDigest, digest(secret, 'grant', grant), purpose],
  );
  return result?.grant_digest ? success({ grant }) : deny();
}
