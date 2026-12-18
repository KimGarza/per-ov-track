import { rejectFlaggedSignup } from './signup-flags.mjs';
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

export function hasAppleIdentity(claims) {
  return /^signinwithapple_/i.test(String(claims['cognito:username'] ?? '')) ||
    providerIdentities(claims).some(identity => identity.provider === 'apple');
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

export async function accountSignInMethods(client, accountSubject) {
  const { rows } = await client.query(
    `SELECT u.id, m.provider, m.provider_subject, i.cognito_username
     FROM users u LEFT JOIN account_sign_in_methods m ON m.user_id=u.id
     LEFT JOIN user_identities i ON m.provider='native' AND i.user_id=u.id
       AND i.provider='cognito' AND i.provider_subject=m.provider_subject
     WHERE u.cognito_sub=$1 AND u.account_status='active'
     ORDER BY m.provider`, [accountSubject],
  );
  if (!rows.length) return null;
  const native = rows.find(row => row.provider === 'native');
  return {
    id: rows[0].id,
    methods: rows.flatMap(row => row.provider ? [row.provider] : []),
    native: native ? { sub: native.provider_subject, username: native.cognito_username } : null,
  };
}

// Only accept ownership asserted by the server-verified token. A Google login
// for a third-party email needs proof of the existing account before linking.
function canLinkEmail(claims, email, identities) {
  if (!verifiedEmail(claims.email_verified) || !email) return false;
  const username = String(claims['cognito:username'] ?? '');
  if (/^google_/i.test(username) || (!username && identities.some(i => i.provider === 'google')))
    return email.endsWith('@gmail.com');
  return !/^signinwithapple_/i.test(username) || !email.endsWith('@privaterelay.appleid.com');
}

export async function accountForEmail(client, email) {
  const { rows } = await client.query(
    `SELECT * FROM users WHERE email IS NOT NULL AND lower(btrim(email))=$1
     ORDER BY created_at,id LIMIT 2`, [email],
  );
  if (rows.length > 1) throw Object.assign(new Error('Existing account needs linking review'), { code: 'ACCOUNT_LINK_CONFLICT' });
  return rows[0];
}

function signInMethods(claims, methods, hasNativePassword) {
  methods = [...methods];
  const username = claims['cognito:username'];
  if (hasNativePassword || (typeof username === 'string' &&
      username && !/^(google|signinwithapple)_/i.test(username))) {
    methods.push({ provider: 'native', subject: claims.sub });
  }
  return methods;
}

// The account row must already be resolved and locked in this transaction.
async function saveSignInMethod(client, userId, provider, subject) {
  const { rows: [method] } = await client.query(
    `INSERT INTO account_sign_in_methods(user_id,provider,provider_subject) VALUES($1,$2,$3)
     ON CONFLICT DO NOTHING RETURNING user_id`, [userId, provider, subject],
  );
  if (method) return;
  const { rows } = await client.query(
    `SELECT 1 FROM account_sign_in_methods WHERE user_id=$1 AND provider=$2 AND provider_subject=$3`,
    [userId, provider, subject],
  );
  if (!rows.length)
    throw Object.assign(new Error('Sign-in method already belongs to another account or is already linked'), { code: 'ACCOUNT_LINK_CONFLICT' });
}

// Called within a transaction, only with verified gateway claims.
export async function provisionAccount(client, claims, { hasNativePassword = false, signupEmailKey } = {}) {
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
    if (user) {
      const { rows } = await client.query(
        `SELECT provider FROM account_sign_in_methods WHERE user_id=$1`, [user.id],
      );
      const googleOnly = rows.length === 1 && rows[0].provider === 'google';
      if (!user.email_verified || !canLinkEmail(claims, email, identities) ||
          (googleOnly && !email.endsWith('@gmail.com'))) {
        throw Object.assign(new Error('Existing account verification required'), { code: 'ACCOUNT_LINK_CONFLICT' });
      }
    }
  }

  const accountSub = user?.cognito_sub ?? sub;
  await lockAccountLifecycle(client, accountSub);
  if (await hasDeletionRecord(client, sub) || (accountSub !== sub && await hasDeletionRecord(client, accountSub)))
    throw new Error('Account unavailable');
  if (user && user.account_status !== 'active') throw new Error('Account unavailable');

  const created = !user;
  if (created) {
    await rejectFlaggedSignup(client, signupEmailKey);
    const inserted = await client.query(
      `INSERT INTO users(id,cognito_sub,email,billing_id,email_verified,first_name,last_name,display_name)
       VALUES($1,$2,$3,$2,$4,$5,$6,$7) RETURNING *`,
      [randomUUID(), sub, email, verifiedEmail(claims.email_verified), claims.given_name ?? null, claims.family_name ?? null, claims.name ?? null],
    );
    user = inserted.rows[0];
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

  // Cognito subjects route sessions and deletion to the account. A subject
  // can represent several methods when Cognito links providers to one profile.
  const { rows: [linked] } = await client.query(
    `INSERT INTO user_identities(provider,provider_subject,user_id,cognito_username)
     VALUES('cognito',$1,$2,$3)
     ON CONFLICT(provider,provider_subject) DO UPDATE SET
       cognito_username=COALESCE(EXCLUDED.cognito_username,user_identities.cognito_username)
     WHERE user_identities.user_id=EXCLUDED.user_id RETURNING user_id`,
    [sub, user.id, claims['cognito:username'] ?? null],
  );
  if (!linked)
    throw Object.assign(new Error('Identity already belongs to another account'), { code: 'ACCOUNT_LINK_CONFLICT' });
  if (verifiedEmail(claims.email_verified) && email) {
    for (const { provider, subject } of signInMethods(claims, identities, hasNativePassword))
      await saveSignInMethod(client, user.id, provider, subject);
  }
  return { user, created };
}

export async function freeAccessFor(client, user, claims, secret) {
  if (!verifiedEmail(claims.email_verified) || !user.email || !secret) return null;
  const key = emailAccessKey(user.email, secret);
  await client.query(`INSERT INTO free_access_windows(email_key) VALUES($1) ON CONFLICT DO NOTHING`, [key]);
  await client.query(`INSERT INTO user_free_access(user_id,email_key) VALUES($1,$2)
    ON CONFLICT(user_id) DO UPDATE SET email_key=EXCLUDED.email_key`, [user.id,key]);
  const result = await client.query('SELECT started_at,expires_at,paid_started_at,(expires_at>NOW() AND paid_started_at IS NULL) AS active,NOW() AS server_now FROM free_access_windows WHERE email_key=$1',[key]);
  return result.rows[0];
}
