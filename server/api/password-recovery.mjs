import { createHmac, randomBytes, randomInt } from 'node:crypto';
import { hasDeletionRecord, lockAccountLifecycle } from './account-deletion.mjs';

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const resetMessage = 'That code is incorrect, expired, or already used. Request a new code if needed.';
const digest = (secret, kind, value) =>
  createHmac('sha256', secret).update(JSON.stringify([kind, value])).digest('hex');
const deny = () => ({ status: 400, body: { error: resetMessage } });
const uncertain = () => ({ status: 409, body: { error: 'The password change could not be confirmed. Try signing in with your new password or request a new code.' } });
const success = (body) => ({ status: 200, body });
const limited = retryAfterSeconds => ({
  status: 429, body: { error: 'Too many requests. Please try again later.', retryAfterSeconds },
});

export const validNewPassword = (password) =>
  typeof password === 'string' && password.length >= 8 && password.length <= 256 &&
  /[A-Z]/.test(password) && /[a-z]/.test(password) && /[0-9]/.test(password) && /[^A-Za-z0-9]/.test(password);

export async function withinLimit(db, key, maximum, seconds) {
  const { rows } = await db.query(
    `INSERT INTO auth_recovery_limits(key,hits,expires_at)
     VALUES($1,1,NOW()+$3::integer*INTERVAL '1 second')
     ON CONFLICT(key) DO UPDATE SET
       hits=CASE WHEN auth_recovery_limits.expires_at<=NOW() THEN 1 ELSE auth_recovery_limits.hits+1 END,
       expires_at=CASE WHEN auth_recovery_limits.expires_at<=NOW() THEN EXCLUDED.expires_at ELSE auth_recovery_limits.expires_at END
     WHERE auth_recovery_limits.expires_at<=NOW() OR auth_recovery_limits.hits<$2
     RETURNING hits`, [key, maximum, seconds],
  );
  if (rows.length) return 0;
  const { rows: [limit] } = await db.query(
    'SELECT GREATEST(1, CEIL(EXTRACT(EPOCH FROM (expires_at - clock_timestamp()))))::int AS seconds FROM auth_recovery_limits WHERE key=$1',
    [key],
  );
  return limit?.seconds ?? seconds;
}

async function reserveCode(db, { emailKey, cooldownKey, deliveryKey, identity, codeDigest, purpose }) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await lockAccountLifecycle(client, 'recovery-email:' + emailKey);
    const { rows: [activeGrant] } = await client.query(
      `SELECT GREATEST(1, CEIL(EXTRACT(EPOCH FROM (expires_at - clock_timestamp()))))::int AS "retryAfterSeconds"
       FROM auth_password_resets WHERE email_key=$1 AND grant_digest IS NOT NULL AND expires_at>clock_timestamp()
         AND (completion_started_at IS NULL OR completion_started_at>clock_timestamp()-INTERVAL '1 minute')
       FOR UPDATE`, [emailKey],
    );
    if (activeGrant) {
      await client.query('ROLLBACK');
      return success({ requested: false, retryAfterSeconds: activeGrant.retryAfterSeconds });
    }
    const retryAfterSeconds = await withinLimit(client, cooldownKey, 1, 60) ||
      await withinLimit(client, deliveryKey, 3, 600);
    if (retryAfterSeconds) {
      await client.query('ROLLBACK');
      return limited(retryAfterSeconds);
    }
    const { rows } = await client.query(
      `INSERT INTO auth_password_resets(email_key,username,subject,code_digest,expires_at,purpose)
       VALUES($1,$2,$3,$4,NOW()+INTERVAL '10 minutes',$5)
       ON CONFLICT(email_key) DO UPDATE SET username=EXCLUDED.username,subject=EXCLUDED.subject,
         code_digest=EXCLUDED.code_digest,purpose=EXCLUDED.purpose,grant_digest=NULL,completion_started_at=NULL,attempts=0,expires_at=EXCLUDED.expires_at
       WHERE auth_password_resets.grant_digest IS NULL OR auth_password_resets.expires_at<=clock_timestamp()
         OR auth_password_resets.completion_started_at<=clock_timestamp()-INTERVAL '1 minute'
       RETURNING 1`, [emailKey, identity.username, identity.sub, codeDigest, purpose],
    );
    if (!rows.length) {
      await client.query('ROLLBACK');
      return success({ requested: false, retryAfterSeconds: 600 });
    }
    await client.query('COMMIT');
    return null;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function releaseUndeliveredCode(db, { emailKey, cooldownKey, deliveryKey, codeDigest }) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await lockAccountLifecycle(client, 'recovery-email:' + emailKey);
    const { rows } = await client.query(
      'DELETE FROM auth_password_resets WHERE email_key=$1 AND code_digest=$2 AND grant_digest IS NULL RETURNING email_key',
      [emailKey, codeDigest],
    );
    if (rows.length) {
      await client.query('DELETE FROM auth_recovery_limits WHERE key=$1', [cooldownKey]);
      await client.query('UPDATE auth_recovery_limits SET hits=GREATEST(hits-1,0) WHERE key=$1', [deliveryKey]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function cleanPasswordRecovery(db) {
  await db.query('DELETE FROM auth_password_resets WHERE expires_at<=NOW()');
  await db.query('DELETE FROM auth_recovery_limits WHERE expires_at<=NOW()');
  // An old Lambda invocation can still finish during a rolling deployment.
  await db.query("UPDATE auth_password_reset_cutoffs SET reset_at=clock_timestamp()+INTERVAL '1 minute' WHERE reset_at='infinity'");
  // Outlive the 30-day refresh window and any ID token issued at its end.
  await db.query("DELETE FROM auth_password_reset_cutoffs WHERE reset_at<=NOW()-INTERVAL '31 days'");
}

export async function handlePasswordRecovery({ action, body, ip, account, db, secret, lookup, send, setPassword }) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('Recovery key unavailable');
  const caller = account ? digest(secret, `account:${action}`, account.id) : digest(secret, `ip:${action}`, ip);
  const retryAfterSeconds = await withinLimit(db, caller, action === 'start' ? 12 : 40, 600);
  if (retryAfterSeconds) return limited(retryAfterSeconds);

  const identity = account ? await account.lookup() : null;
  if (account && !identity)
    return { status: 409, body: { error: 'Password sign-in is unavailable for this account.' } };
  const address = identity ? identity.email : body.email;
  const email = typeof address === 'string' ? address.trim().toLowerCase() : '';
  if (email.length > 254 || !emailPattern.test(email))
    return { status: 400, body: { error: 'Enter a valid email address.' } };
  const emailKey = digest(secret, 'email', email);
  const purpose = !account && body.purpose === 'signup' ? 'signup' : 'reset';
  const subject = identity?.sub ?? null;
  if (action === 'complete') {
    if (typeof body.grant !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(body.grant)) return deny();
    const password = body.password;
    if (!validNewPassword(password))
      return { status: 422, body: { error: 'Your password does not meet the requirements.' } };

    const client = await db.connect();
    let resetLock;
    let dispatched = false;
    try {
      await client.query('BEGIN');
      const findReset = (lock = false) => client.query(
        `SELECT r.email_key,r.username,r.subject,r.completion_started_at,COALESCE(u.cognito_sub,r.subject) AS account_sub
         FROM auth_password_resets r
         LEFT JOIN user_identities i ON i.provider='cognito' AND i.provider_subject=r.subject
         LEFT JOIN users u ON u.id=i.user_id
         WHERE r.grant_digest=$1 AND r.email_key=$2 AND r.purpose=$3 AND r.expires_at>NOW()
           AND ($4::text IS NULL OR r.subject=$4)${lock ? ' FOR UPDATE OF r' : ''}`,
        [digest(secret, 'grant', body.grant), emailKey, purpose, subject],
      );
      const { rows: [candidate] } = await findReset();
      if (!candidate) {
        await client.query('ROLLBACK');
        return deny();
      }
      if (candidate.completion_started_at) {
        await client.query('ROLLBACK');
        return uncertain();
      }
      {
        const { rows: [lock] } = await client.query(
          'SELECT pg_try_advisory_lock(hashtextextended($1, 20261215)) AS acquired', [candidate.account_sub],
        );
        if (!lock.acquired) {
          await client.query('ROLLBACK');
          return { status: 503, body: { error: 'Password change is already processing. Try again shortly.' } };
        }
        resetLock = candidate.account_sub;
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
      if (reset.completion_started_at) {
        await client.query('ROLLBACK');
        return uncertain();
      }
      let previousCutoff;
      const restoreCutoff = async () => {
        if (previousCutoff) await client.query(
          'UPDATE auth_password_reset_cutoffs SET reset_at=$2::timestamptz WHERE cognito_sub=$1',
          [candidate.account_sub, previousCutoff],
        );
        else await client.query('DELETE FROM auth_password_reset_cutoffs WHERE cognito_sub=$1', [candidate.account_sub]);
      };
      if (purpose === 'reset') {
        // The cutoff must survive an API crash and cover the external Lambda's
        // execution window. Later sign-ins are accepted even after an interruption.
        const { rows: [previous] } = await client.query(
          'SELECT reset_at::text AS cutoff FROM auth_password_reset_cutoffs WHERE cognito_sub=$1',
          [candidate.account_sub],
        );
        previousCutoff = previous?.cutoff;
        await client.query(
          `INSERT INTO auth_password_reset_cutoffs(cognito_sub,reset_at)
           VALUES($1,clock_timestamp()+INTERVAL '1 minute')
           ON CONFLICT(cognito_sub) DO UPDATE SET reset_at=GREATEST(auth_password_reset_cutoffs.reset_at,EXCLUDED.reset_at)`,
          [candidate.account_sub],
        );
      }
      await client.query('UPDATE auth_password_resets SET completion_started_at=clock_timestamp() WHERE email_key=$1', [reset.email_key]);
      await client.query('COMMIT');
      await client.query('BEGIN');
      await lockAccountLifecycle(client, candidate.account_sub);
      reset = await lockedReset();
      if (!reset) {
        if (purpose === 'reset' && !await hasDeletionRecord(client, candidate.account_sub)) await restoreCutoff();
        await client.query('COMMIT');
        return deny();
      }
      dispatched = true;
      const result = await setPassword(reset.username, reset.subject, email, password, purpose);
      if (purpose === 'reset') {
        if (!result.updated) await restoreCutoff();
        else await client.query(
          'UPDATE auth_password_reset_cutoffs SET reset_at=clock_timestamp() WHERE cognito_sub=$1',
          [reset.account_sub],
        );
      }
      if (!result.updated) {
        await client.query('UPDATE auth_password_resets SET completion_started_at=NULL WHERE email_key=$1', [reset.email_key]);
        await client.query('COMMIT');
        return result.invalidPassword
          ? { status: 422, body: { error: 'Choose a different password that meets the requirements.' } }
          : deny();
      }
      await client.query('DELETE FROM auth_password_resets WHERE email_key=$1', [reset.email_key]);
      await client.query('COMMIT');
      return success({ updated: true });
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      if (dispatched) return uncertain();
      throw error;
    } finally {
      if (resetLock) {
        try {
          await client.query('SELECT pg_advisory_unlock(hashtextextended($1, 20261215))', [resetLock]);
        } catch (error) {
          client.release(error);
          throw error;
        }
      }
      client.release();
    }
  }

  if (action === 'start') {
    const publicReset = !account && purpose === 'reset';
    const acknowledged = success({ requested: true });
    const recipient = identity ?? await lookup(email, purpose);
    if (!recipient) return publicReset ? acknowledged : success({ requested: false });
    const code = String(randomInt(0, 100_000_000)).padStart(8, '0');
    const reservation = { emailKey, identity: recipient, purpose, codeDigest: digest(secret, 'code', [emailKey, code]),
      cooldownKey: digest(secret, 'cooldown', email), deliveryKey: digest(secret, 'request', email) };
    const blocked = await reserveCode(db, reservation);
    if (blocked) return publicReset ? acknowledged : blocked;
    try {
      await send({ email, code, deliver: true, purpose });
    } catch (error) {
      await releaseUndeliveredCode(db, reservation);
      if (publicReset) {
        console.error('Password reset delivery could not be confirmed', { name: error.name });
        return acknowledged;
      }
      throw error;
    }
    return acknowledged;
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
       AND ($5::text IS NULL OR subject=$5)
     RETURNING grant_digest`, [emailKey, codeDigest, digest(secret, 'grant', grant), purpose, subject],
  );
  return result?.grant_digest ? success({ grant }) : deny();
}
