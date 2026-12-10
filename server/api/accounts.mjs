import { hasDeletionRecord, lockAccountLifecycle } from './account-deletion.mjs';
import { createHmac, randomUUID } from 'node:crypto';

export const verifiedEmail = value => value === true || value === 'true';
export function emailAccessKey(email, secret) {
  if (typeof email !== 'string' || !email.trim() || typeof secret !== 'string' || secret.length < 32)
    throw new Error('Free access identity is not configured');
  return createHmac('sha256', secret).update(email.trim().toLowerCase()).digest('hex');
}

function providerIdentities(claims) {
  try {
    const value = typeof claims.identities === 'string' ? JSON.parse(claims.identities) : claims.identities;
    return (Array.isArray(value) ? value : []).flatMap(identity => {
      const provider = { Google: 'google', SignInWithApple: 'apple' }[identity?.providerName];
      return provider && typeof identity.userId === 'string' && identity.userId
        ? [{ provider, subject: identity.userId }] : [];
    });
  } catch {
    return [];
  }
}

export async function accountForSubject(client, sub) {
  const { rows: [user] } = await client.query(
    `SELECT u.* FROM users u
     WHERE u.id=COALESCE(
       (SELECT user_id FROM user_identities WHERE provider='cognito' AND provider_subject=$1),
       (SELECT id FROM users WHERE cognito_sub=$1)
     )`, [sub],
  );
  return user;
}

// Only accept ownership asserted by the server-verified token. A Google login
// for a third-party email needs proof of the existing account before linking.
function canLinkEmail(claims, email, identities) {
  if (!verifiedEmail(claims.email_verified) || !email) return false;
  const username = String(claims['cognito:username'] ?? '');
  if (/^google_/i.test(username) || (!username && identities.some(i => i.provider === 'google')))
    return email.endsWith('@gmail.com');
  return true;
}

export async function accountForEmail(client, email) {
  const { rows } = await client.query(
    `SELECT * FROM users WHERE email_verified AND email IS NOT NULL AND lower(btrim(email))=$1
     ORDER BY created_at,id LIMIT 2`, [email],
  );
  if (rows.length > 1) throw Object.assign(new Error('Existing account needs linking review'), { code: 'ACCOUNT_LINK_CONFLICT' });
  return rows[0];
}

async function recreationGate(client, emailKey) {
  const { rows: [counts] } = await client.query(
    `SELECT EXISTS(SELECT 1 FROM deleted_accounts WHERE email_key=$1) AS recreated,
       count(*) FILTER (WHERE created_at>now()-interval '30 days')::int AS recent,
       count(*)::int AS yearly
     FROM account_recreations WHERE email_key=$1 AND created_at>now()-interval '365 days'`, [emailKey],
  );
  if (counts.recreated && (counts.recent >= 10 || counts.yearly >= 20)) {
    await client.query(
      `INSERT INTO flagged_accounts(email_key,recreations_30_days,recreations_365_days)
       VALUES($1,$2,$3) ON CONFLICT(email_key) DO UPDATE SET
       recreations_30_days=EXCLUDED.recreations_30_days,
       recreations_365_days=EXCLUDED.recreations_365_days,flagged_at=now()`,
      [emailKey, counts.recent, counts.yearly],
    );
    return { blocked: true };
  }
  return { recreated: counts.recreated };
}

// Called within a transaction, only with verified gateway claims.
export async function provisionAccount(client, claims, secret) {
  const sub = claims.sub;
  if (!sub) throw new Error('Identity missing');
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : null;
  const identities = providerIdentities(claims);
  if (email && verifiedEmail(claims.email_verified)) {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 20261210))', [email]);
  }
  let user = await accountForSubject(client, sub);
  if (!user && email && verifiedEmail(claims.email_verified)) {
    user = await accountForEmail(client, email);
    if (user && !canLinkEmail(claims, email, identities))
      throw Object.assign(new Error('Existing account verification required'), { code: 'ACCOUNT_LINK_CONFLICT' });
  }

  const accountSub = user?.cognito_sub ?? sub;
  await lockAccountLifecycle(client, accountSub);
  if (await hasDeletionRecord(client, sub) || (accountSub !== sub && await hasDeletionRecord(client, accountSub)))
    throw new Error('Account unavailable');
  if (user && user.account_status !== 'active') throw new Error('Account unavailable');

  const created = !user;
  if (created) {
    const emailKey = secret && email && verifiedEmail(claims.email_verified) ? emailAccessKey(email, secret) : null;
    const gate = emailKey ? await recreationGate(client, emailKey) : {};
    if (gate.blocked) return { blocked: true };
    const inserted = await client.query(
      `INSERT INTO users(id,cognito_sub,email,billing_id,email_verified,first_name,last_name,display_name)
       VALUES($1,$2,$3,$2,$4,$5,$6,$7) RETURNING *`,
      [randomUUID(), sub, email, verifiedEmail(claims.email_verified), claims.given_name ?? null, claims.family_name ?? null, claims.name ?? null],
    );
    user = inserted.rows[0];
    if (gate.recreated) await client.query(
      'INSERT INTO account_recreations(account_sub,email_key) VALUES($1,$2)', [sub, emailKey],
    );
  } else {
    const updated = await client.query(
      `UPDATE users SET first_name=COALESCE(NULLIF(first_name,''),$2),
       last_name=COALESCE(NULLIF(last_name,''),$3),display_name=COALESCE(NULLIF(display_name,''),$4),
       email_verified=email_verified OR ($5 AND COALESCE(lower(btrim(email))=$6,false)),
       last_login_at=NOW(),updated_at=NOW() WHERE id=$1 AND account_status='active' RETURNING *`,
      [user.id, claims.given_name ?? null, claims.family_name ?? null, claims.name ?? null,
        verifiedEmail(claims.email_verified) && email !== null, email],
    );
    user = updated.rows[0];
    if (!user) throw new Error('Account unavailable');
  }

  if (user.email_verified && user.email) {
    // Existing duplicate rows remain untouched until reviewed. The email lock
    // prevents a simultaneous signup from creating another row for this email.
    const { rows: [owner] } = await client.query(
      `INSERT INTO account_email_owners(email,user_id) VALUES($1,$2)
       ON CONFLICT(email) DO NOTHING RETURNING user_id`, [user.email.trim().toLowerCase(), user.id],
    );
    if (!owner && created) throw Object.assign(new Error('Existing account needs linking review'), { code: 'ACCOUNT_LINK_CONFLICT' });
  }

  for (const { provider, subject } of [{ provider: 'cognito', subject: sub }, ...identities]) {
    const { rows: [linked] } = await client.query(
      `INSERT INTO user_identities(provider,provider_subject,user_id,cognito_username) VALUES($1,$2,$3,$4)
       ON CONFLICT(provider,provider_subject) DO UPDATE SET
       cognito_username=COALESCE(EXCLUDED.cognito_username,user_identities.cognito_username)
       WHERE user_identities.user_id=EXCLUDED.user_id RETURNING user_id`,
      [provider, subject, user.id, provider === 'cognito' && typeof claims['cognito:username'] === 'string'
        ? claims['cognito:username'] : null],
    );
    if (linked?.user_id !== user.id) throw new Error('Identity already belongs to another account');
  }
  return { user, created };
}

export async function freeAccessFor(client, user, claims, secret) {
  if (!verifiedEmail(claims.email_verified) || !user.email || !secret) return null;
  const key = emailAccessKey(user.email, secret);
  const { rows: [history] } = await client.query(
    'SELECT count(*)::int AS deletions FROM deleted_accounts WHERE email_key=$1', [key],
  );
  if (history.deletions > 3) return null;
  await client.query('INSERT INTO free_access_windows(email_key) VALUES($1) ON CONFLICT DO NOTHING', [key]);
  await client.query(`INSERT INTO user_free_access(user_id,email_key) VALUES($1,$2)
    ON CONFLICT(user_id) DO UPDATE SET email_key=EXCLUDED.email_key`, [user.id, key]);
  const result = await client.query('SELECT started_at,expires_at,expires_at>NOW() AS active,NOW() AS server_now FROM free_access_windows WHERE email_key=$1', [key]);
  return result.rows[0];
}
