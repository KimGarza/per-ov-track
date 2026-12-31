import { flagRepeatedSignup } from './signup-flags.mjs';
import { emailAccessKey, provisionAccount, accountForSubject, accountForEmail, freeAccessFor, verifiedEmail } from './accounts.mjs';
import { refundPolicy } from './refund-policy.mjs';
import { fetchBillingStatus } from './billing.mjs';

export class AccessVerificationSuperseded extends Error {}

export const isPaidRoute = (path) =>
  !path.endsWith('/users/me/sync') && /\/(?:cycle|sync)(?:\/|$)/.test(path);
export async function verifyAndSaveAccess({
  db,
  userId,
  email,
  apiKey,
  environment,
  fetchImpl,
  freeAccessKey,
  emailVerified = false,
  identities,
  username,
  billingVerifier,
  freeOnly = false,
}) {
  if (!['dev', 'stage', 'prod'].includes(environment))
    throw new Error('Billing environment not configured');
  if (freeOnly && environment !== 'dev') throw new Error('Dev trial access only');
  const claims = { sub: userId, email, email_verified: emailVerified, identities, 'cognito:username': username };
  const setup = await db.connect();
  let billingId;
  let verificationOrder;
  try {
    const existing = (await accountForSubject(setup, userId)) ??
      (verifiedEmail(emailVerified) && typeof email === 'string' && email.trim()
        ? await accountForEmail(setup, email.trim().toLowerCase()) : null);
    const { rows } = await setup.query("SELECT nextval('subscription_verification_order') AS verification_order");
    billingId = existing?.billing_id ?? userId;
    verificationOrder = rows[0].verification_order;
  } finally {
    setup.release();
  }

  // No connection or account lock is held while waiting for the billing provider.
  let status;
  let billingVerificationUnavailable = false;
  let billingDiagnostic;
  if (!freeOnly && !apiKey && !billingVerifier) billingDiagnostic = 'BILLING_NOT_CONFIGURED';
  if (!freeOnly && (apiKey || billingVerifier)) {
    try {
      status = billingVerifier
        ? await billingVerifier(billingId)
        : await fetchBillingStatus({
            userId: billingId,
            apiKey,
            allowSandbox: ['dev', 'stage'].includes(environment),
            fetchImpl,
          });
    } catch (error) {
      billingVerificationUnavailable = true;
      billingDiagnostic = ['BILLING_SECRET_ACCESS_DENIED', 'BILLING_SECRET_MISSING', 'BILLING_PROVIDER_UNAVAILABLE', 'BILLING_PROVIDER_CONFIGURATION', 'BILLING_PROVIDER_RESPONSE'].includes(error?.code) ? error.code : 'BILLING_VERIFICATION_FAILED';
      console.error('Billing provider verification unavailable', { name: error?.name });
    }
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const signupEmailKey = freeAccessKey && verifiedEmail(emailVerified) && typeof email === 'string'
      ? emailAccessKey(email, freeAccessKey) : undefined;
    const { user, created } = await provisionAccount(client, claims, { signupEmailKey });
    if (user.billing_id !== billingId) throw new Error('Billing identity changed');
    const free = await freeAccessFor(client, user, claims, freeAccessKey);
    if (created) await flagRepeatedSignup(client, signupEmailKey);
    const clock = await client.query('SELECT clock_timestamp() AS server_now');
    const serverNow = clock.rows[0].server_now;
    if (status?.active && (!(Date.parse(status.expiresAt) > Date.parse(serverNow)) ||
        (environment === 'prod' && status.sandbox !== false))) {
      billingDiagnostic = environment === 'prod' && status.sandbox !== false ? 'BILLING_ENVIRONMENT_MISMATCH' : 'BILLING_EXPIRED';
      status = { ...status, active: false };
    }
    billingDiagnostic ??= status?.billingDiagnostic;
    if (billingVerificationUnavailable && !free?.active) {
      // Preserve the billing identity for checkout. A provider outage does not
      // supply a new verified entitlement or replace an existing one.
      await client.query('COMMIT');
      return {
        active: false,
        expiresAt: null,
        subscriptionActive: false,
        accessKind: 'none',
        billingVerificationUnavailable: true,
        freeAccessEndsAt: free?.paid_started_at ? null : free?.expires_at ?? null,
        ...(billingDiagnostic && { billingDiagnostic }),
        serverNow,
        planPromptSeen: user.plan_prompt_seen,
        billingId: user.billing_id,
      };
    }
    const subscriptionActive = status?.active === true;
    const billingPolicy = environment === 'prod' ? await refundPolicy(client, {
      emailKey: freeAccessKey && user.email && verifiedEmail(user.email_verified) ? emailAccessKey(user.email, freeAccessKey) : signupEmailKey, secret: freeAccessKey, status, now: serverNow,
    }) : {};
    const accessKind = subscriptionActive
        ? 'subscription'
        : free?.active
          ? 'free'
          : 'none';
    if (accessKind === 'free')
      status = {
        active: true,
        expiresAt: free.expires_at,
        sandbox: false,
        productId: null,
      };
    else if (!status)
      status = {
        active: false,
        expiresAt: null,
        sandbox: false,
        productId: null,
      };
    // The local trial check may refresh free access but never replace current paid access.
    if (!freeOnly || accessKind === 'free') {
      const saved = await client.query(
        `INSERT INTO subscription_access(user_id,active,expires_at,verified_until,is_sandbox,product_id,access_kind,verification_order,billing_store)
        VALUES($1,$2,$3,LEAST(NOW()+INTERVAL '5 minutes',COALESCE($3::timestamptz,NOW())),$4,$5,$6,$7,$8)
        ON CONFLICT(user_id) DO UPDATE SET active=EXCLUDED.active,expires_at=EXCLUDED.expires_at,
          verified_until=EXCLUDED.verified_until,is_sandbox=EXCLUDED.is_sandbox,product_id=EXCLUDED.product_id,access_kind=EXCLUDED.access_kind,verification_order=EXCLUDED.verification_order,billing_store=EXCLUDED.billing_store,updated_at=NOW()
        WHERE subscription_access.verification_order < EXCLUDED.verification_order
          AND (NOT $9::boolean OR subscription_access.access_kind <> 'subscription'
            OR NOT subscription_access.active
            OR subscription_access.expires_at <= NOW())
        RETURNING user_id`,
        [
          user.id,
          status.active,
          status.expiresAt,
          status.sandbox ?? false,
          status.productId ?? null,
          accessKind,
          verificationOrder,
          status.store ?? null,
          freeOnly,
        ],
      );
      if (!freeOnly && !saved.rows.length) throw new AccessVerificationSuperseded('Access verification was superseded');
    }
    if (subscriptionActive && status.sandbox === false && free && !free.paid_started_at) {
      await client.query(
        `UPDATE free_access_windows w SET paid_started_at=statement_timestamp()
         FROM user_free_access f WHERE f.user_id=$1 AND f.email_key=w.email_key AND w.paid_started_at IS NULL`,
        [user.id],
      );
    }
    await client.query('COMMIT');
    return {
      active: status.active,
      expiresAt: status.expiresAt,
      subscriptionActive,
      accessKind,
      freeAccessEndsAt: subscriptionActive || free?.paid_started_at ? null : free?.expires_at ?? null,
      serverNow,
      planPromptSeen: user.plan_prompt_seen,
      billingId: user.billing_id,
      ...billingPolicy,
      ...(billingDiagnostic && { billingDiagnostic }),
    };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

// Every SQL statement runs in an authenticated, non-owner RLS transaction.
// Billing/account/support routes use the owner connection separately; none accepts paid flags.
export function entitledPool(db, userId, environment, previewFamily = null) {
  const connect = async () => {
    const client = await db.connect();
    let transaction = false;
    return {
      async query(sql, params) {
        const command = sql.trim().toUpperCase();
        if (command === 'BEGIN') {
          if (transaction) throw new Error('Nested transaction');
          await client.query('BEGIN');
          transaction = true;
          await client.query('SET LOCAL ROLE crimson_paid_data');
          await client.query(
            "SELECT set_config('app.cognito_sub',$1,true),set_config('app.billing_environment',$2,true)",
            [userId, environment],
          );
          if (previewFamily) {
            await client.query("SELECT set_config('app.dev_preview_session',$1,true)", [previewFamily]);
          }
          return { rows: [] };
        }
        if (!transaction) throw new Error('Paid query requires transaction');
        const result = await client.query(sql, params);
        if (command === 'COMMIT' || command === 'ROLLBACK') transaction = false;
        return result;
      },
      release() {
        if (transaction) {
          void client.query('ROLLBACK').finally(() => client.release());
          transaction = false;
        } else client.release();
      },
    };
  };
  return {
    connect,
    async query(sql, params) {
      const client = await connect();
      try {
        await client.query('BEGIN');
        const result = await client.query(sql, params);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
