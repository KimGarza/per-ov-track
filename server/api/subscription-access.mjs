import { provisionAccount, freeAccessFor } from './accounts.mjs';
import { fetchBillingStatus } from './billing.mjs';

// Origin is only a development scope check, not proof of an authentic browser/app.
export function allowsDevelopmentBrowser(event, environment, enabled) {
  let origin;
  try {
    origin = new URL(event.headers?.origin);
  } catch {
    return false;
  }
  return (
    environment === 'dev' &&
    enabled === 'true' &&
    event.headers?.['x-crimson-dev-browser'] === '1' &&
    ['http:', 'https:'].includes(origin.protocol) &&
    ['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)
  );
}
export const isPaidRoute = (path) =>
  !path.endsWith('/users/me/sync') && /\/(?:cycle|sync)(?:\/|$)/.test(path);
export async function verifyAndSaveAccess({
  db,
  userId,
  email,
  apiKey,
  environment,
  fetchImpl,
  developmentBrowser = false,
  freeAccessKey,
  emailVerified = false,
  identities,
  billingVerifier,
}) {
  if (!['dev', 'stage', 'prod'].includes(environment))
    throw new Error('Billing environment not configured');
  if (developmentBrowser && environment !== 'dev')
    throw new Error('Development access forbidden');
  // Serializing per account keeps simultaneous verification responses from overwriting a newer result.
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { user } = await provisionAccount(client, {
      sub: userId,
      email,
      email_verified: emailVerified,
      identities,
    });
    const free = await freeAccessFor(
      client,
      user,
      { email, email_verified: emailVerified },
      freeAccessKey,
    );
    let status;
    let billingError;
    if (developmentBrowser)
      status = {
        active: true,
        expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        sandbox: true,
        productId: 'development_browser',
      };
    else if (apiKey) {
      try {
        status = billingVerifier
          ? await billingVerifier(user.billing_id)
          : await fetchBillingStatus({
              userId: user.billing_id,
              apiKey,
              allowSandbox: environment !== 'prod',
              fetchImpl,
            });
      } catch (error) {
        billingError = error;
      }
    }
    const subscriptionActive = status?.active === true && !developmentBrowser;
    const accessKind = developmentBrowser
      ? 'development'
      : subscriptionActive
        ? 'subscription'
        : free?.active
          ? 'free'
          : 'none';
    if (accessKind === 'none' && billingError) throw billingError;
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
    await client.query(
      `INSERT INTO subscription_access(user_id,active,expires_at,verified_until,is_sandbox,product_id,access_kind)
      VALUES($1,$2,$3,LEAST(NOW()+INTERVAL '5 minutes',COALESCE($3::timestamptz,NOW())),$4,$5,$6)
      ON CONFLICT(user_id) DO UPDATE SET active=EXCLUDED.active,expires_at=EXCLUDED.expires_at,
        verified_until=EXCLUDED.verified_until,is_sandbox=EXCLUDED.is_sandbox,product_id=EXCLUDED.product_id,access_kind=EXCLUDED.access_kind,updated_at=NOW()`,
      [
        user.id,
        status.active,
        status.expiresAt,
        status.sandbox ?? false,
        status.productId ?? null,
        accessKind,
      ],
    );
    const clock = await client.query('SELECT NOW() AS server_now');
    await client.query('COMMIT');
    return {
      active: status.active,
      expiresAt: status.expiresAt,
      subscriptionActive,
      accessKind,
      freeAccessEndsAt: free?.expires_at ?? null,
      serverNow: clock.rows[0].server_now,
      planPromptSeen: user.plan_prompt_seen,
      billingId: user.billing_id,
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
export function entitledPool(db, userId, environment) {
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
