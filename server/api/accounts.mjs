import { hasDeletionRecord, lockAccountLifecycle } from './account-deletion.mjs';
import { createHmac, randomUUID } from 'node:crypto';
export const verifiedEmail = value => value === true || value === 'true';
export function emailAccessKey(email, secret) {
  if (typeof email !== 'string' || !email.trim() || typeof secret !== 'string' || secret.length < 32) throw new Error('Free access identity is not configured');
  return createHmac('sha256', secret).update(email.trim().toLowerCase()).digest('hex');
}
// Called only with API Gateway-verified JWT claims, never client JSON identity fields.
export async function provisionAccount(client, claims) {
  const sub = claims.sub;
  if (!sub) throw new Error('Identity missing');
  await lockAccountLifecycle(client, sub);
  if (await hasDeletionRecord(client, sub)) throw new Error('Account unavailable');
  const email = typeof claims.email === 'string' ? claims.email.trim().toLowerCase() : null;
  const inserted = await client.query(`INSERT INTO users(id,cognito_sub,email,billing_id,email_verified,first_name,last_name,display_name)
    VALUES($1,$2,$3,$2,$4,$5,$6,$7) ON CONFLICT(cognito_sub) DO NOTHING RETURNING *`, [randomUUID(),sub,email,verifiedEmail(claims.email_verified),claims.given_name ?? null,claims.family_name ?? null,claims.name ?? null]);
  const created = inserted.rows.length > 0;
  const updated = created ? inserted : await client.query(`UPDATE users SET email=COALESCE($2,email),email_verified=$3,
    first_name=COALESCE(NULLIF($4,''),first_name),last_name=COALESCE(NULLIF($5,''),last_name),
    display_name=COALESCE(NULLIF($6,''),display_name),last_login_at=NOW(),updated_at=NOW()
    WHERE cognito_sub=$1 RETURNING *`, [sub,email,verifiedEmail(claims.email_verified),claims.given_name ?? null,claims.family_name ?? null,claims.name ?? null]);
  const user = updated.rows[0];
  if (!user || user.account_status !== 'active') throw new Error('Account unavailable');
  await client.query(`INSERT INTO user_identities(provider,provider_subject,user_id) VALUES('cognito',$1,$2)
    ON CONFLICT(provider,provider_subject) DO NOTHING`, [sub,user.id]);
  let identities = [];
  try { identities = typeof claims.identities === 'string' ? JSON.parse(claims.identities) : claims.identities ?? []; } catch { /* No inferred email-based linking. */ }
  for (const identity of Array.isArray(identities) ? identities : []) {
    const provider = { Google: 'google', SignInWithApple: 'apple' }[identity.providerName];
    if (!provider || typeof identity.userId !== 'string' || !identity.userId) continue;
    const linked = await client.query(`INSERT INTO user_identities(provider,provider_subject,user_id) VALUES($1,$2,$3)
      ON CONFLICT(provider,provider_subject) DO UPDATE SET provider_subject=EXCLUDED.provider_subject RETURNING user_id`, [provider,identity.userId,user.id]);
    if (linked.rows[0]?.user_id !== user.id) throw new Error('Identity already belongs to another account');
  }
  return { user, created };
}
export async function freeAccessFor(client, user, claims, secret) {
  if (!verifiedEmail(claims.email_verified) || !claims.email || !secret) return null;
  const key = emailAccessKey(claims.email, secret);
  await client.query(`INSERT INTO free_access_windows(email_key) VALUES($1) ON CONFLICT DO NOTHING`, [key]);
  await client.query(`INSERT INTO user_free_access(user_id,email_key) VALUES($1,$2)
    ON CONFLICT(user_id) DO UPDATE SET email_key=EXCLUDED.email_key`, [user.id,key]);
  const result = await client.query('SELECT started_at,expires_at,expires_at>NOW() AS active,NOW() AS server_now FROM free_access_windows WHERE email_key=$1',[key]);
  return result.rows[0];
}
