import { legacyCycleWritable, legacyCycleWrite } from './legacy-cycle-write.mjs';
import { notificationDelivery } from './notification-delivery.mjs';
import { allowsSubscriptionPreview, changeSubscriptionPreview, subscriptionPreview } from './dev-subscription-preview.mjs';
import { deliverAccountNotifications } from './account-notifications.mjs';
import { savePreferredName } from './account-profile.mjs';
import { flagRepeatedSignup } from './signup-flags.mjs';
import { acceptTermsVersion, currentTerms, termsStatus } from './terms.mjs';
import { exportAccountPage } from './account-export.mjs';
import { compactSync } from './sync-retention.mjs';
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda';
import { requestDeletion, finishDeletion, finishClaimedDeletion, hasDeletionRecord, claimPendingDeletion, processBillingDeletion } from './account-deletion.mjs';
import { receiveSupport, deliverSupport } from './support.mjs';
import { provisionAccount, emailAccessKey, accountForSubject, accountSignInMethods, freeAccessFor, hasAppleIdentity, verifiedEmail } from './accounts.mjs';
import { isCalendarDate, parseResetRange } from './reset-range.mjs';
import {
  AccessVerificationSuperseded,
  entitledPool,
  isPaidRoute,
  verifyAndSaveAccess,
} from './subscription-access.mjs';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import {
  SecretsManagerClient,
  GetSecretValueCommand,
} from '@aws-sdk/client-secrets-manager';
import pg from 'pg';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import {
  CognitoIdentityProviderClient,
  AdminDeleteUserCommand,
  ListUsersCommand,
} from '@aws-sdk/client-cognito-identity-provider';
import { issueOfflineAccess } from './offline-access.mjs';
import { handleUnifiedSync } from './unified-sync.mjs';
import { accountJournalKeyService } from './journal-account-key.mjs';
import { handleCycleSync } from './cycle-sync.mjs';
import { handleSupportAdmin } from './support-admin.mjs';
import { handleAccountSecurityRoutes } from './account-security-routes.mjs';
import { cancelDeletedAccountRenewals, fetchBillingStatus } from './billing.mjs';
import { consumeDeletionGrant } from './account-deletion-verification.mjs';
import { cleanPasswordRecovery, handlePasswordRecovery } from './password-recovery.mjs';

const secrets = new SecretsManagerClient({});
const emailClient = new SESv2Client({});
const cognito = new CognitoIdentityProviderClient({});
let poolPromise;
const json = (statusCode, body) => ({
  statusCode,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store' },
  body: JSON.stringify(body),
});
async function rawPool() {
  if (!poolPromise) {
    poolPromise = (async () => {
      const result = await secrets.send(
        new GetSecretValueCommand({ SecretId: process.env.DB_SECRET_ARN }),
      );
      const credential = JSON.parse(result.SecretString);
      const ca = readFileSync(new URL('./rds-ca.pem', import.meta.url), 'utf8');
      return new pg.Pool({
        host: process.env.DB_HOST,
        port: 5432,
        database: process.env.DB_NAME,
        user: credential.username,
        password: credential.password,
        ssl: { ca, rejectUnauthorized: true },
        max: 2,
        connectionTimeoutMillis: 5000,
        idleTimeoutMillis: 10000,
      });
    })().catch((err) => {
      poolPromise = undefined;
      throw err;
    });
  }
  return poolPromise;
}
let freeAccessKeyPromise;
async function freeAccessKey() {
  if (!process.env.FREE_ACCESS_SECRET_ARN) return undefined;
  if (!freeAccessKeyPromise)
    freeAccessKeyPromise = secrets
      .send(
        new GetSecretValueCommand({
          SecretId: process.env.FREE_ACCESS_SECRET_ARN,
        }),
      )
      .then((result) => JSON.parse(result.SecretString).key)
      .catch((error) => {
        freeAccessKeyPromise = undefined;
        throw error;
      });
  return freeAccessKeyPromise;
}
async function relay(operation, payload) {
  const result = await new LambdaClient({
    maxAttempts: 1,
    requestHandler: { requestTimeout: 12000, connectionTimeout: 2000 },
  }).send(
    new InvokeCommand({
      FunctionName: process.env.EXTERNAL_RELAY_NAME,
      Payload: Buffer.from(JSON.stringify({ operation, ...payload })),
    }),
  );
  if (result.FunctionError) {
    const error = new Error('External service unavailable');
    if (operation === 'billing') {
      const type = JSON.parse(new TextDecoder().decode(result.Payload))?.errorType;
      if (['AccessDeniedException', 'AccessDenied'].includes(type)) error.code = 'BILLING_SECRET_ACCESS_DENIED';
      else if (type === 'ResourceNotFoundException') error.code = 'BILLING_SECRET_MISSING';
      else if (['BILLING_PROVIDER_UNAVAILABLE', 'BILLING_PROVIDER_CONFIGURATION', 'BILLING_PROVIDER_RESPONSE'].includes(type)) error.code = type;
    }
    throw error;
  }
  return JSON.parse(new TextDecoder().decode(result.Payload));
}
async function cancelDeletionBilling(billingId) {
  if (process.env.APP_ENV !== 'prod') throw new Error('Live cancellation unavailable');
  if (process.env.EXTERNAL_RELAY_NAME) return relay('billing-deletion', { billingId });
  const secret = await secrets.send(new GetSecretValueCommand({ SecretId: process.env.REVENUECAT_SECRET_ARN }));
  return cancelDeletedAccountRenewals({ userId: billingId, apiKey: JSON.parse(secret.SecretString).secretApiKey });
}
async function recoveryServices(db, accountBound = false) {
  return {
    db, secret: await freeAccessKey(),
    lookup: (email, purpose) => relay('recovery-lookup', { email, purpose }),
    send: async (message) => {
      const { sent } = await relay('recovery-email', message);
      if (!sent) throw new Error('Recovery email was not accepted');
    },
    setPassword: (username, sub, email, password, purpose) =>
      relay('recovery-complete', { username, sub, email, password, purpose, accountBound }),
  };
}
function recoveryBody(event) {
  if (event.isBase64Encoded || typeof event.body !== 'string' || event.body.length > 4096) throw new Error();
  const body = JSON.parse(event.body);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
  return body;
}
const protectedTesterEmail = 'testeraccount@crimsonrhythm.app';
const isProtectedTester = user => user?.email_verified === true && user.email?.trim().toLowerCase() === protectedTesterEmail;

async function deleteIdentity(sub, username) {
  if (process.env.EXTERNAL_RELAY_NAME) {
    await relay('delete-identity', { sub, username });
    return;
  }
  const identity = await cognito.send(
    new ListUsersCommand({
      UserPoolId: process.env.COGNITO_USER_POOL_ID,
      Filter: `sub = "${sub}"`,
      Limit: 2,
    }),
  );
  if (!identity.Users?.length) return;
  if (identity.Users.length !== 1) throw new Error('Identity ambiguous');
  await cognito.send(
    new AdminDeleteUserCommand({
      UserPoolId: process.env.COGNITO_USER_POOL_ID,
      Username: identity.Users[0].Username,
    }),
  );
}
export async function handler(event) {
  // Browsers send preflight without bearer credentials. API Gateway owns CORS headers.
  if (event?.requestContext?.http?.method === 'OPTIONS') {
    return {
      statusCode: 204,
      headers: { 'cache-control': 'no-store' },
      body: '',
    };
  }
  if (event?.internalOperation === 'billing-health' && !event.requestContext) {
    const environment = process.env.APP_ENV;
    if (!['dev', 'stage', 'prod'].includes(environment) ||
        typeof event.fixtureId !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(event.fixtureId))
      return json(400, { error: 'Invalid billing test fixture' });
    try {
      const result = await relay('billing-health', { billingId: event.fixtureId });
      if (!result.test || result.active !== (environment !== 'prod'))
        return json(503, { error: 'Billing fixture or environment mismatch' });
      return json(200, { status: 'ok' });
    } catch (error) {
      console.error('Billing configuration check failed', { name: error?.name });
      return json(503, { error: 'Billing configuration unavailable' });
    }
  }
  if (event?.internalOperation === 'dev-account-reset' && !event.requestContext) {
    if (process.env.APP_ENV !== 'dev' || process.env.DB_NAME !== 'crimrhyth_dev' ||
        process.env.AWS_LAMBDA_FUNCTION_NAME !== 'crimrhyth-dev-api-handler')
      return json(403, { error: 'Dev reset unavailable' });
    const { action, source, cursor, sub, confirmation } = event;
    if (!(action === 'scan' && ['database', 'pool'].includes(source) &&
          (cursor == null || (typeof cursor === 'string' && cursor.length <= 4096))) &&
        !(action === 'delete' && typeof sub === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(sub) &&
          confirmation === 'DELETE ALL DEV USERS') &&
        !(action === 'finish' && confirmation === 'DELETE ALL DEV USERS'))
      return json(400, { error: 'Invalid dev reset request' });
    try {
      const db = await rawPool();
      async function scanPool(cursor) {
        const page = await relay('list-dev-reset-subjects', { cursor });
        const { rows } = await db.query(
          `SELECT u.cognito_sub, i.provider_subject FROM users u
            LEFT JOIN user_identities i ON i.user_id=u.id AND i.provider='cognito'
            WHERE u.email_verified IS TRUE AND lower(btrim(u.email))=$1`,
          [protectedTesterEmail],
        );
        const protectedSubjects = new Set(rows.flatMap(row => [row.cognito_sub, row.provider_subject]));
        return { ...page, subjects: page.subjects.filter(subject => !protectedSubjects.has(subject)), preserved: page.preserved || rows.length > 0 };
      }
      if (action === 'finish') {
        let cursor;
        let preserved = false;
        do {
          const page = await scanPool(cursor);
          if (page.subjects?.length) return json(409, { error: 'Dev identities still exist' });
          preserved ||= page.preserved === true;
          cursor = page.next;
        } while (cursor);
        const { rows } = await db.query('SELECT email,email_verified FROM users');
        if (rows.some(user => !isProtectedTester(user)))
          return json(409, { error: 'Dev accounts still exist' });
        if (preserved || rows.length) return json(200, { reset: true, protectedTesterPreserved: true });
        const { rows: [result] } = await db.query('SELECT public.finish_dev_account_reset() AS reset');
        return result?.reset ? json(200, { reset: true }) : json(409, { error: 'Dev accounts still exist' });
      }
      if (action === 'delete') {
        const user = await accountForSubject(db, sub);
        const pool = await relay('list-dev-reset-subjects', { sub });
        if (isProtectedTester(user) || pool.preserved)
          return json(200, { deleted: false, protectedTesterPreserved: true });
        await requestDeletion(db, sub, null, { reopenCompleted: true });
        // Resolve by stable subject so missing or stale usernames cannot block cleanup.
        if (!await finishDeletion(db, sub, (subject) => deleteIdentity(subject, null)))
          return json(409, { error: 'Account deletion is still pending' });
        return json(200, { deleted: true });
      }
      if (source === 'pool') return json(200, await scanPool(cursor));
      const { rows } = await db.query(
        `SELECT u.cognito_sub AS sub, ARRAY(
          SELECT i.provider_subject FROM user_identities i WHERE i.user_id=u.id AND i.provider='cognito'
        ) AS linked_subjects
        FROM users u WHERE u.cognito_sub>$1
          AND NOT (u.email_verified IS TRUE AND COALESCE(lower(btrim(u.email))=$2,false))
          ORDER BY u.cognito_sub LIMIT 25`,
        [cursor ?? '', protectedTesterEmail],
      );
      return json(200, {
        subjects: rows.map(row => row.sub),
        linkedSubjects: rows.flatMap(row => row.linked_subjects),
        next: rows.length === 25 ? rows.at(-1).sub : null,
      });
    } catch (error) {
      console.error('Dev account reset failed', { action, source, name: error.name, code: error.code });
      return json(503, { error: 'Dev account reset temporarily unavailable' });
    }
  }
  if (
    event?.internalOperation === 'deletion-maintenance' &&
    !event.requestContext
  ) {
    const db = await rawPool();
    const subject = await claimPendingDeletion(db);
    let processed = 0;
    let failed = false;
    try {
      if (subject) { await finishClaimedDeletion(db, subject, deleteIdentity); processed++; }
    } catch (error) {
      failed = true;
      console.error('Scheduled deletion deferred', { name: error.name, code: error.code });
    }
    if (process.env.APP_ENV === 'prod') {
      try {
        if (await processBillingDeletion(db, cancelDeletionBilling)) processed++;
        await db.query("DELETE FROM billing_refund_history WHERE refunded_at<=NOW()-INTERVAL '365 days'");
      } catch (error) {
        failed = true;
        console.error('Scheduled billing cleanup deferred', { name: error.name, code: error.code });
      }
    }
    return json(failed ? 503 : 200, { processed });
  }
  if (
    event?.internalOperation === 'support-maintenance' &&
    !event.requestContext
  ) {
    const result = await deliverSupport(await rawPool(), async (message) =>
      relay('support', { message }),
    );
    const notifications = notificationDelivery(process.env.APP_ENV, process.env.DEV_NOTIFICATION_INBOX);
    if (notifications.enabled) {
      await deliverAccountNotifications(await rawPool(), message => relay('account-notification', message), notifications.recipient);
    }
    await compactSync(await rawPool());
    const db = await rawPool();
    await cleanPasswordRecovery(db);
    if (process.env.APP_ENV === 'dev' && process.env.DB_NAME === 'crimrhyth_dev')
      await db.query('DELETE FROM dev_subscription_previews WHERE expires_at <= NOW()').catch(error => {
        if (error.code !== '42P01') throw error;
      });
    await db.query("DELETE FROM account_deletion_verification WHERE expires_at<=NOW()");
    await db.query('DELETE FROM auth_session_revocations WHERE expires_at<=NOW()');
    return json(200, result);
  }
  const method = event.requestContext?.http?.method;
  const path = event.rawPath ?? '';
  if (method === 'GET' && path.endsWith('/privacy/current')) {
    const type = event.queryStringParameters?.document ?? 'privacy';
    if (!['privacy', 'consumer_health'].includes(type)) return json(400, { error: 'Unknown policy' });
    try {
      const { rows: [current] } = await (await rawPool()).query(
        `SELECT d.snapshot FROM privacy_document_publications p
         JOIN privacy_document_versions d USING(document, version) WHERE p.document=$1`,
        [type],
      );
      return current ? json(200, current.snapshot) : json(503, { error: 'Policy unavailable' });
    } catch {
      return json(503, { error: 'Policy unavailable' });
    }
  }
  if (method === 'GET' && path.endsWith('/terms/current')) {
    try { return json(200, await currentTerms(await rawPool())); }
    catch (error) {
      console.error('Published terms unavailable', { name: error.name, code: error.code });
      return json(503, { error: 'The current Terms of Service could not be loaded.' });
    }
  }
  if (method === 'GET' && path.endsWith('/health'))
    return json(200, { status: 'ok' });
  // Internal database health check. API Gateway's catch-all route still requires Cognito JWT.
  // GitHub Actions invokes this directly with IAM; no public unauthenticated DB route is created.
  if (method === 'GET' && path === '/db-health') {
    try {
      const db = await rawPool();
      const { rows: [connection] } = await db.query(`
        SELECT current_user = 'crimson_api_runtime' AS restricted,
               COALESCE((SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()), false) AS "tlsActive",
               lower(current_setting('rds.force_ssl', true)) IN ('on', '1') AS "tlsRequired"`);
      const healthy = connection?.restricted === true && connection.tlsActive === true;
      return json(healthy ? 200 : 503, {
        status: healthy ? 'ok' : 'unavailable',
        tlsActive: connection?.tlsActive === true,
        tlsRequired: connection?.tlsRequired === true,
      });
    } catch (error) {
      console.error('Private database health check failed', {
        name: error.name,
        code: error.code,
      });
      return json(503, { status: 'unavailable' });
    }
  }
  const recovery = method === 'POST' && path.match(/(?:^|\/)auth\/password-reset\/(start|verify|complete)$/)?.[1];
  if (recovery) {
    let body;
    try {
      body = recoveryBody(event);
    } catch {
      return json(400, { error: 'Invalid password reset request.' });
    }
    const started = Date.now();
    try {
      const result = await handlePasswordRecovery({
        action: recovery, body, ip: event.requestContext.http.sourceIp ?? 'unknown',
        ...await recoveryServices(await rawPool()),
      });
      if (recovery === 'start' && result.status === 200)
        await new Promise(resolve => setTimeout(resolve, Math.max(0, 800 - (Date.now() - started))));
      return json(result.status, result.body);
    } catch (error) {
      console.error('Password recovery unavailable', { name: error.name, code: error.code });
      return json(503, { error: 'Password recovery is temporarily unavailable. Please try again.' });
    }
  }
  const tokenClaims = event.requestContext?.authorizer?.jwt?.claims;
  const authSubject = tokenClaims?.sub;
  if (!authSubject) return json(401, { error: 'Authentication required' });
  if (tokenClaims.token_use !== 'id') return json(401, { error: 'Invalid session token.' });
  let userId;
  try {
    const db = await rawPool();
    userId = (await accountForSubject(db, authSubject))?.cognito_sub ?? authSubject;
    if (!(method === 'DELETE' && path.endsWith('/users/me')) &&
        (await hasDeletionRecord(db, authSubject) ||
          (userId !== authSubject && await hasDeletionRecord(db, userId))))
      return json(403, { error: 'ACCOUNT_DELETED' });
  } catch {
    return json(503, { error: 'Unable to verify account status.' });
  }
  const tokenFamily = tokenClaims.origin_jti ?? tokenClaims.jti;
  const authenticatedAt = Number(tokenClaims.auth_time);
  // A refresh changes iat. The cutoff compares the original authentication time.
  const authTime = Number.isSafeInteger(authenticatedAt) && authenticatedAt > 0
    ? authenticatedAt : null;
  try {
    const db = await rawPool();
    const ended = await db.query(
      `SELECT false AS reset_pending FROM auth_session_revocations WHERE token_family=$1 AND expires_at>NOW()
       UNION ALL
       SELECT isfinite(reset_at) AND reset_at>clock_timestamp() AS reset_pending
         FROM auth_password_reset_cutoffs WHERE cognito_sub IN ($2,$4)
         AND ($3::bigint IS NULL OR $3 <= EXTRACT(EPOCH FROM reset_at))
       ORDER BY reset_pending LIMIT 1`,
      [tokenFamily ?? null, authSubject, authTime, userId],
    );
    if (ended.rows[0]?.reset_pending) return json(503, { error: 'Password change is processing. Try again shortly.' });
    if (ended.rows.length) return json(401, { error: 'Session ended. Sign in again.' });
    if (method === 'POST' && path.endsWith('/auth/sign-out')) {
      if (!tokenFamily) return json(409, { error: 'This session cannot be revoked by the API.' });
      // Retain for the maximum Cognito refresh lifetime configured for this client.
      await db.query(
        "INSERT INTO auth_session_revocations(token_family,expires_at) VALUES($1,NOW()+INTERVAL '31 days') ON CONFLICT(token_family) DO NOTHING",
        [tokenFamily],
      );
      if (allowsSubscriptionPreview(process.env.APP_ENV, process.env.DB_NAME, tokenFamily))
        await db.query('DELETE FROM dev_subscription_previews p USING users u WHERE p.user_id=u.id AND u.cognito_sub=$1 AND p.session_family=$2', [userId, tokenFamily]).catch(error => {
          if (error.code !== '42P01') throw error;
        });
      return json(200, { signedOut: true });
    }
  } catch {
    return json(503, { error: 'Unable to verify your session.' });
  }
  let paidDb;
  const pool = async () => paidDb ?? (await rawPool());
  const claims = event.requestContext.authorizer.jwt.claims;
  const verifyAccess = async ({ freeOnly = false } = {}) => {
    if (!verifiedEmail(claims.email_verified))
      throw new Error('Verified email required');
    const billingVerifier = freeOnly ? undefined : process.env.EXTERNAL_RELAY_NAME
      ? (billingId) => relay('billing', { billingId })
      : process.env.REVENUECAT_SECRET_ARN
        ? async (billingId) => {
            const secret = await secrets.send(new GetSecretValueCommand({
              SecretId: process.env.REVENUECAT_SECRET_ARN,
            }));
            return fetchBillingStatus({
              userId: billingId,
              apiKey: JSON.parse(secret.SecretString).secretApiKey,
              testOnly: ['dev', 'stage'].includes(process.env.APP_ENV),
            });
          }
        : undefined;
    const options = {
      db: await rawPool(),
      userId: authSubject,
      email: claims.email,
      username: claims['cognito:username'],
      emailVerified: claims.email_verified,
      identities: claims.identities,
      environment: process.env.APP_ENV,
      freeAccessKey: await freeAccessKey(),
      billingVerifier,
      freeOnly,
    };
    try {
      return await verifyAndSaveAccess(options);
    } catch (error) {
      // Another request committed a newer result. Recheck once so overlapping
      // reads do not fail an otherwise valid access check or return stale access.
      if (!(error instanceof AccessVerificationSuperseded)) throw error;
      return verifyAndSaveAccess(options);
    }
  };
  const previewFamily = allowsSubscriptionPreview(process.env.APP_ENV, process.env.DB_NAME, tokenClaims.origin_jti)
    ? tokenClaims.origin_jti : null;
  const readPreview = async () => {
    if (!previewFamily) return null;
    try {
      return await subscriptionPreview(await rawPool(), userId, previewFamily);
    } catch (error) {
      // The dev app remains usable while the matching migration is being applied.
      if (error.code === '42P01') return null;
      throw error;
    }
  };
  if (path.endsWith('/billing/dev-preview') && (method === 'GET' || method === 'POST')) {
    if (!previewFamily || !verifiedEmail(claims.email_verified)) return json(404, { error: 'Not found' });
    try {
      const db = await rawPool();
      const consent = await termsStatus(db, userId);
      if (!consent.termsAccepted) return json(403, { error: 'TERMS_REQUIRED' });
      if (method === 'GET') return json(200, await readPreview());
      let input;
      try { input = recoveryBody(event); } catch { return json(400, { error: 'Invalid plan' }); }
      if (input.action === 'cancel' || input.action === 'end') {
        const ended = await changeSubscriptionPreview(db, userId, previewFamily, input.action);
        return ended ? json(200, { updated: true }) : json(404, { error: 'Preview unavailable' });
      }
      if (!['monthly', 'annual'].includes(input.plan)) return json(400, { error: 'Invalid plan' });
      const result = await subscriptionPreview(db, userId, previewFamily, input.plan);
      return result ? json(200, result) : json(403, { error: 'Preview unavailable' });
    } catch {
      return json(503, { error: 'Preview unavailable' });
    }
  }
  // This dev projection only confirms a verified account's existing trial.
  // It cannot issue paid access or change the regular billing endpoint's mode.
  const devTrialStatus = path.endsWith('/billing/dev-trial');
  if (devTrialStatus && (process.env.APP_ENV !== 'dev' || process.env.DB_NAME !== 'crimrhyth_dev'))
    return json(404, { error: 'Not found' });
  if (method === 'POST' && (devTrialStatus || path.endsWith('/billing/choose-later'))) {
    try {
      const access = await verifyAccess({ freeOnly: devTrialStatus });
      if (!access.active && access.freeAccessEndsAt && Date.parse(access.freeAccessEndsAt) <= Date.parse(access.serverNow)) return json(402, { error: 'SUBSCRIPTION_REQUIRED' });
      if (access.billingVerificationUnavailable) throw new Error('Billing verification unavailable');
      if (!access.active) return json(402, { error: 'SUBSCRIPTION_REQUIRED' });
      await (
        await rawPool()
      ).query('UPDATE users SET plan_prompt_seen=true WHERE cognito_sub=$1', [
        userId,
      ]);
      return json(200, { ...access, planPromptSeen: true });
    } catch {
      return json(503, { error: 'Unable to check access. Please try again.' });
    }
  }
  if (method === 'GET' && (devTrialStatus || path.endsWith('/billing/status'))) {
    try {
      const preview = await readPreview();
      const access = preview ?? await verifyAccess({ freeOnly: devTrialStatus });
      Object.assign(access, await termsStatus(await rawPool(), userId));
      if (!devTrialStatus && event.queryStringParameters?.testStoreSdk === '1' &&
          ['dev', 'stage'].includes(process.env.APP_ENV) && process.env.REVENUECAT_SECRET_ARN) {
        const sdkKey = await secrets.send(new GetSecretValueCommand({ SecretId: process.env.REVENUECAT_SECRET_ARN }))
          .then(secret => {
            const config = JSON.parse(secret.SecretString);
            const value = config.testStoreSdkKey ?? config.apiKey;
            return typeof value === 'string' && /^test_[a-zA-Z0-9]+$/.test(value) ? value : undefined;
          }).catch(() => undefined);
        if (sdkKey) access.testStoreSdkKey = sdkKey;
      }
      if (devTrialStatus || preview || !access.active) return json(200, access);
      return json(200, {
        ...access,
        ...issueOfflineAccess(
          access,
          authSubject,
          event.queryStringParameters?.device,
          await freeAccessKey(),
        ),
      });
    } catch (error) {
      console.error('Billing status unavailable', {
        requestId: event.requestContext?.requestId,
        name: error?.name,
        code: error?.code,
      });
      return json(503, {
        error: 'Unable to verify subscription. Please try again.',
      });
    }
  }
  if (method === 'POST' && path.endsWith('/users/me/terms')) {
    let input;
    try { input = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'Invalid JSON' }); }
    if (input?.agree !== true || typeof input.version !== 'string' || input.version.length > 100) return json(400, { error: 'TERMS_ACCEPTANCE_REQUIRED' });
    try {
      const db = await rawPool();
      if (await acceptTermsVersion(db, userId, input.version)) return json(200, { accepted: true });
      return json(409, { error: 'Reload the current Terms of Service before accepting.' });
    } catch (error) { console.error('Terms acceptance unavailable', { name: error.name, code: error.code }); return json(503, { error: 'Terms acceptance could not be saved' }); }
  }
  const supportAdmin = await handleSupportAdmin({
    method, path, event, claims, authSubject, tokenFamily, getDb: rawPool,
    recoveryBody, recoveryServices, deleteIdentity, json,
  });
  if (supportAdmin) return supportAdmin;
  const accountSecurity = await handleAccountSecurityRoutes({
    method, path, event, tokenFamily, authSubject, userId, getDb: rawPool, relay, recoveryBody, recoveryServices, json,
  });
  if (accountSecurity) return accountSecurity;
  const consentExempt = path.endsWith('/users/me/sync') || path.endsWith('/users/me/terms') || path.endsWith('/billing/status') || path.endsWith('/auth/sign-out') || (['GET', 'DELETE'].includes(method) && path.endsWith('/users/me'));
  if (!consentExempt) {
    try {
      if (!(await termsStatus(await rawPool(), userId)).termsAccepted) return json(403, { error: 'TERMS_REQUIRED' });
    } catch { return json(503, { error: 'Unable to verify terms acceptance' }); }
  }
  if (isPaidRoute(path)) {
    try {
      const db = await rawPool();
      const environment = process.env.APP_ENV;
      if (!verifiedEmail(claims.email_verified) || !['dev', 'stage', 'prod'].includes(environment))
        throw new Error('Cannot verify access');
      const cached = await db.query(
        `SELECT 1 FROM subscription_access a JOIN users u ON u.id=a.user_id
         WHERE u.cognito_sub=$1 AND a.active AND a.verified_until>NOW() AND a.expires_at>NOW()
           AND (NOT a.is_sandbox OR $2 IN ('dev','stage'))
           AND ((a.access_kind='subscription' AND ($2 NOT IN ('dev','stage') OR a.is_sandbox)) OR (a.access_kind='free' AND EXISTS (
             SELECT 1 FROM user_free_access x JOIN free_access_windows w USING(email_key)
             WHERE x.user_id=u.id AND w.paid_started_at IS NULL AND w.expires_at>NOW()
           )))`,
        [userId, environment],
      );
      const preview = await readPreview();
      if (!preview && !cached.rows.length) {
        const access = await verifyAccess();
        if (access.billingVerificationUnavailable) throw new Error('Billing verification unavailable');
        if (!access.active) return json(402, { error: 'SUBSCRIPTION_REQUIRED' });
      }
      paidDb = entitledPool(db, userId, environment, preview ? previewFamily : null);
    } catch {
      return json(503, {
        error: 'Subscription verification unavailable. Please try again.',
      });
    }
  }
  if (method === 'POST' && path.endsWith('/sync/journal-key')) {
    try {
      const service = accountJournalKeyService(await freeAccessKey());
      if (!service) return json(503, { error: 'Journal temporarily unavailable' });
      return handleUnifiedSync(await pool(), userId, method, { action: 'journal-account-key', migrate: JSON.parse(event.body || '{}').migrate === true }, service);
    } catch {
      return json(503, { error: 'Journal temporarily unavailable' });
    }
  }
  if (
    path.endsWith('/sync') &&
    !path.endsWith('/users/me/sync') &&
    !path.endsWith('/cycle/sync') &&
    ['GET', 'POST'].includes(method)
  ) {
    let input;
    try {
      input =
        method === 'GET'
          ? (event.queryStringParameters ?? {})
          : JSON.parse(event.body || '{}');
    } catch {
      return json(400, { error: 'Invalid JSON' });
    }
    return handleUnifiedSync(await pool(), userId, method, input);
  }
  if (method === 'GET' && path.endsWith('/users/me/export')) {
    try {
      const result = await exportAccountPage(await rawPool(), userId, event.queryStringParameters?.cursor);
      return json(result.status, result.body);
    } catch (error) {
      console.error('Account export unavailable', { name: error.name, code: error.code });
      return json(503, { error: 'Account export temporarily unavailable' });
    }
  }
  if (method === 'PATCH' && path.endsWith('/users/me/profile-name')) {
    let input;
    try { input = recoveryBody(event); } catch { return json(400, { error: 'Invalid name request' }); }
    try {
      const result = await savePreferredName(await rawPool(), userId, input);
      return json(result.status, result.body);
    } catch (error) {
      console.error('Preferred name could not be saved', { name: error.name });
      return json(503, { error: 'Could not save your name.' });
    }
  }
  if (method === 'POST' && path.endsWith('/support/messages')) {
    try {
      const input = JSON.parse(event.body || '{}');
      const result = await receiveSupport(await rawPool(), userId, input);
      return json(result.status, result.body);
    } catch (error) {
      console.error('Support submission unavailable', { name: error.name });
      return json(503, {
        error:
          'Support request could not be confirmed. Retry with the same request.',
      });
    }
  }
  if (method === 'POST' && path.endsWith('/users/me/sync')) {
    try {
      const claims = event.requestContext.authorizer.jwt.claims;
      const db = await pool();
      if (!verifiedEmail(claims.email_verified) || typeof claims.email !== 'string' || !claims.email.trim())
        return json(403, { error: 'Verify your email before continuing.' });
      let input = {};
      try { input = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'Invalid JSON' }); }
      const username = claims['cognito:username'];
      const profile = /^(google|signinwithapple)_/i.test(username ?? '')
        ? await relay('cognito-sign-in-profile', { username, sub: claims.sub })
        : null;
      const identityClaims = profile?.identities
        ? { ...claims, identities: profile.identities }
        : claims;
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const secret = await freeAccessKey();
        const signupEmailKey = secret ? emailAccessKey(claims.email, secret) : undefined;
        const { user, created } = await provisionAccount(client, identityClaims, {
          hasNativePassword: profile?.hasNativePassword, signupEmailKey,
        });
        if (input?.termsAccepted === true && typeof input.termsVersion === 'string' && input.termsVersion.length <= 100)
          await acceptTermsVersion(client, user.cognito_sub, input.termsVersion);
        await freeAccessFor(client, user, claims, secret);
        if (created) await flagRepeatedSignup(client, signupEmailKey);
        const consent = await termsStatus(client, user.cognito_sub);
        await client.query('COMMIT');
        return json(200, {
          user: {
            id: user.id,
            display_name: user.display_name,
            preferred_name: user.preferred_name,
            name_prompt_pending: user.name_prompt_pending,
            created_at: user.created_at,
            billing_id: user.billing_id,
            account_subject: user.cognito_sub,
          },
          created,
          ...consent,
        });
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      if (error.code === 'SIGNUP_REVIEW_REQUIRED') return json(403, { error: 'SIGNUP_REVIEW_REQUIRED' });
      if (error.code === 'ACCOUNT_LINK_CONFLICT' || error.code === '23505')
        return json(409, { error: 'This sign-in method could not be linked. Contact support.' });
      if (error.code === 'TERMS_REQUIRED') return json(428, { error: 'TERMS_REQUIRED' });
      console.error('User sync failed', { name: error.name, code: error.code });
      return json(503, { error: 'Account sync temporarily unavailable' });
    }
  }
  if (method === 'GET' && path.endsWith('/users/me')) {
    try {
      const db = await pool();
      const { rows } = await db.query(
        'SELECT id, email, avatar, created_at, cognito_sub AS account_subject FROM users WHERE cognito_sub = $1',
        [userId],
      );
      return rows.length
        ? json(200, { user: rows[0] })
        : json(404, { error: 'Account not initialized' });
    } catch (error) {
      console.error('Account fetch failed', {
        name: error.name,
        code: error.code,
      });
      return json(503, { error: 'Account unavailable' });
    }
  }
  if (method === 'DELETE' && path.endsWith('/users/me')) {
    let grant;
    try { grant = recoveryBody(event).grant; } catch {}
    if (!tokenFamily || typeof grant !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(grant))
      return json(403, { error: 'Verify your email before deleting your account.' });
    let db;
    let appleDisconnectRequired = hasAppleIdentity(claims);
    try {
      db = await rawPool();
      if (!appleDisconnectRequired) {
        try {
          const signIn = await accountSignInMethods(db, userId);
          appleDisconnectRequired = signIn?.methods.includes('apple') === true;
        } catch (error) {
          // Apple guidance must never block account deletion.
          console.warn('Sign-in methods unavailable during deletion', { name: error.name });
        }
      }
      const secret = await freeAccessKey();
      const requested = await requestDeletion(
        db, authSubject, typeof claims['cognito:username'] === 'string' ? claims['cognito:username'] : null,
        { queueBilling: process.env.APP_ENV === 'prod', authorize: (client, accountSubject) => consumeDeletionGrant(client, {
          secret, session: [authSubject, tokenFamily], grant, accountSubject,
        }) },
      );
      if (requested === false) return json(403, { error: 'Verify your sign-in before deleting your account.' });
    } catch (error) {
      console.error('Account deletion request failed', { name: error.name });
      return json(503, { error: 'Deletion could not be confirmed. Try again.' });
    }
    try {
      if (!await finishDeletion(db, authSubject, deleteIdentity)) {
        const { rows } = await db.query(
          'SELECT completed_at FROM account_deletions WHERE cognito_sub=$1',
          [authSubject],
        );
        if (!rows[0]?.completed_at)
          return json(202, { deleted: false, pending: true, ...(appleDisconnectRequired && { appleDisconnectRequired }) });
      }
      return json(200, { deleted: true, ...(appleDisconnectRequired && { appleDisconnectRequired }), ...(process.env.APP_ENV === 'prod' && { billingCleanupQueued: true }) });
    } catch (error) {
      console.error('Account deletion pending', { name: error.name });
      return json(202, { deleted: false, pending: true, ...(appleDisconnectRequired && { appleDisconnectRequired }), ...(process.env.APP_ENV === 'prod' && { billingCleanupQueued: true }) });
    }
  }
  if (method === 'PATCH' && path.endsWith('/users/me')) {
    try {
      const input = JSON.parse(event.body || '{}');
      if (
        input.avatar != null &&
        !['flower', 'dove', 'heart', 'cross', 'sun', 'leaf'].includes(
          input.avatar,
        )
      )
        return json(400, { error: 'Unknown avatar' });
      const db = await pool();
      const { rows } = await db.query(
        'UPDATE users SET avatar = $1, updated_at = NOW() WHERE cognito_sub = $2 RETURNING avatar, email',
        [input.avatar ?? null, userId],
      );
      return rows.length
        ? json(200, { user: rows[0] })
        : json(404, { error: 'Account not initialized' });
    } catch (error) {
      if (error.code === '23505')
        return json(409, { error: 'Username already taken' });
      console.error('Account update failed', { code: error.code });
      return json(503, { error: 'Account update unavailable' });
    }
  }
  if (path.endsWith('/cycle/sync') && ['GET', 'POST'].includes(method)) {
    let input;
    try {
      input = method === 'GET'
        ? { since: Number(event.queryStringParameters?.since ?? 0), after: event.queryStringParameters?.after }
        : JSON.parse(event.body || '{}');
    } catch {
      return json(400, { error: 'Invalid JSON' });
    }
    return handleCycleSync(await pool(), userId, method, input);
  }
  if (
    path.endsWith('/users/me/preferences') &&
    ['GET', 'PUT'].includes(method)
  ) {
    try {
      const db = await pool();
      if (method === 'GET') {
        const { rows } = await db.query(
          'SELECT theme FROM user_preferences WHERE user_id=(SELECT id FROM users WHERE cognito_sub=$1)',
          [userId],
        );
        return json(200, { preferences: rows[0] ?? null });
      }
      const input = JSON.parse(event.body || '{}');
      if (!['grace', 'petal', 'burgundy', 'sanctuary'].includes(input.theme))
        return json(400, { error: 'Unknown theme' });
      const result = await legacyCycleWrite(db, userId, (client) => client.query(
        `INSERT INTO user_preferences(user_id,theme)
        SELECT id,$2 FROM users WHERE cognito_sub=$1
        ON CONFLICT(user_id) DO UPDATE SET theme=EXCLUDED.theme,updated_at=NOW() RETURNING theme`,
        [userId, input.theme],
      ));
      if (!result) return json(409, { error: 'APP_UPDATE_REQUIRED' });
      const { rows } = result;
      return rows.length
        ? json(200, { preferences: rows[0] })
        : json(404, { error: 'Account unavailable' });
    } catch (error) {
      console.error('Preferences unavailable', { code: error.code });
      return json(503, { error: 'Preferences unavailable' });
    }
  }
  if (method === 'POST' && path.endsWith('/cycle/reset')) {
    try {
      const input = JSON.parse(event.body || '{}');
      const range = parseResetRange(input);
      if (!range) return json(400, { error: 'Invalid reset range' });
      const { scope, from, through } = range;
      const db = await pool();
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        if (!await legacyCycleWritable(client, userId)) {
          await client.query('ROLLBACK');
          return json(409, { error: 'APP_UPDATE_REQUIRED' });
        }
        const user = await client.query(
          'SELECT id FROM users WHERE cognito_sub=$1',
          [userId],
        );
        if (!user.rows.length) throw new Error('Account unavailable');
        const uid = user.rows[0].id;
        await client.query(
          'INSERT INTO cycle_sync_accounts(user_id) VALUES($1) ON CONFLICT DO NOTHING',
          [uid],
        );
        const state = await client.query(
          'SELECT revision,generation FROM cycle_sync_accounts WHERE user_id=$1 FOR UPDATE',
          [uid],
        );
        const revision = Number(state.rows[0].revision) + 1;
        await client.query(
          'UPDATE cycle_sync_accounts SET revision=$2,generation=generation+1,reset_from=$3,reset_to=$4 WHERE user_id=$1',
          [uid, revision, from, through],
        );
        await client.query(
          scope === 'all'
            ? 'UPDATE cycle_day_entries SET kind=NULL,flow=NULL,cervical_mucus=NULL,mood=NULL,symptoms=NULL,notes=NULL,diary=NULL,diary_style=NULL,reflection=NULL,deleted_at=NOW(),sync_revision=$2 WHERE user_id=$1'
            : 'UPDATE cycle_day_entries SET kind=NULL,flow=NULL,cervical_mucus=NULL,mood=NULL,symptoms=NULL,notes=NULL,diary=NULL,diary_style=NULL,reflection=NULL,deleted_at=NOW(),sync_revision=$4 WHERE user_id=$1 AND entry_date BETWEEN $2::date AND $3::date',
          scope === 'all' ? [uid, revision] : [uid, from, through, revision],
        );
        if (scope === 'all') {
          await client.query(
            'DELETE FROM cycle_profiles WHERE user_id = (SELECT id FROM users WHERE cognito_sub = $1)',
            [userId],
          );
        }
        await client.query('COMMIT');
        return json(200, {
          reset: true,
          generation: Number(state.rows[0].generation) + 1,
          revision,
        });
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      console.error('Cycle reset failed', { code: error.code });
      return json(503, { error: 'Cycle reset unavailable' });
    }
  }
  if (path.endsWith('/cycle/profile') && ['GET', 'PUT'].includes(method)) {
    try {
      const db = await pool();
      if (method === 'GET') {
        const { rows } = await db.query(
          'SELECT onboarding_completed_at, last_period_start, last_ovulation_date, pregnancy_intent, cycle_length_days, period_length_days, ovulation_day,prediction_start,use_custom_lengths,predictions_enabled FROM cycle_profiles WHERE user_id = (SELECT id FROM users WHERE cognito_sub = $1)',
          [userId],
        );
        return json(200, { profile: rows[0] ?? null });
      }
      const input = JSON.parse(event.body || '{}');
      const allowed = ['trying', 'struggling', 'no', 'pregnant', 'unsure'];
      const validDate = (value) =>
        value == null ||
        (isCalendarDate(value) && value <= new Date().toISOString().slice(0, 10));
      if (
        !validDate(input.predictionStart) ||
        !validDate(input.lastPeriodStart) ||
        !validDate(input.lastOvulation) ||
        (input.pregnancyIntent != null &&
          !allowed.includes(input.pregnancyIntent))
      )
        return json(400, { error: 'Invalid cycle profile' });
      const length = input.cycleLength ?? 28,
        periodLength = input.periodLength ?? 5;
      if (
        !Number.isInteger(length) ||
        length < 21 ||
        length > 45 ||
        !Number.isInteger(periodLength) ||
        periodLength < 1 ||
        periodLength > 10
      )
        return json(400, { error: 'Invalid cycle lengths' });
      const ovulationDay = input.ovulationDay ?? length - 13;
      if (
        !Number.isInteger(ovulationDay) ||
        ovulationDay < 1 ||
        ovulationDay > length ||
        (input.useCustomLengths != null &&
          typeof input.useCustomLengths !== 'boolean') ||
        (input.predictionsEnabled != null &&
          typeof input.predictionsEnabled !== 'boolean')
      )
        return json(400, { error: 'Invalid prediction settings' });
      const { rows } = await db.query(
        `INSERT INTO cycle_profiles (user_id, onboarding_completed_at, last_period_start, last_ovulation_date, pregnancy_intent, cycle_length_days, period_length_days,ovulation_day,prediction_start,use_custom_lengths,predictions_enabled)
         SELECT id, NOW(), $2::date, $3::date, $4, $5, $6,$7,$8::date,$9,$10 FROM users WHERE cognito_sub = $1
         ON CONFLICT (user_id) DO UPDATE SET onboarding_completed_at = NOW(), last_period_start = EXCLUDED.last_period_start,
           last_ovulation_date = EXCLUDED.last_ovulation_date, pregnancy_intent = EXCLUDED.pregnancy_intent,
           cycle_length_days = EXCLUDED.cycle_length_days, period_length_days = EXCLUDED.period_length_days, ovulation_day=EXCLUDED.ovulation_day,prediction_start=EXCLUDED.prediction_start,use_custom_lengths=EXCLUDED.use_custom_lengths,predictions_enabled=EXCLUDED.predictions_enabled, updated_at = NOW()
         RETURNING user_id`,
        [
          userId,
          input.lastPeriodStart ?? null,
          input.lastOvulation ?? null,
          input.pregnancyIntent ?? null,
          length,
          periodLength,
          ovulationDay,
          input.predictionStart ?? null,
          input.useCustomLengths ?? false,
          input.predictionsEnabled ?? null,
        ],
      );
      return rows.length
        ? json(200, { saved: true })
        : json(404, { error: 'Account not initialized' });
    } catch (error) {
      console.error('Cycle profile request failed', {
        name: error.name,
        code: error.code,
      });
      return json(503, { error: 'Cycle profile unavailable' });
    }
  }
  if (path.endsWith('/cycle/days') && ['GET', 'PUT'].includes(method)) {
    try {
      const db = await pool();
      if (method === 'GET') {
        const { rows } = await db.query(
          'SELECT entry_date, kind, confirmed, flow, cervical_mucus, mood, symptoms, notes, diary, diary_style, reflection FROM cycle_day_entries WHERE user_id = (SELECT id FROM users WHERE cognito_sub = $1) ORDER BY entry_date DESC LIMIT 1000',
          [userId],
        );
        return json(200, { entries: rows });
      }
      const input = JSON.parse(event.body || '{}');
      if (
        !isCalendarDate(input?.date) ||
        ![null, 'menstrual', 'ovulation'].includes(input.kind ?? null)
      )
        return json(400, { error: 'Invalid day entry' });
      if (input.date > new Date().toISOString().slice(0, 10))
        return json(400, { error: 'Future entries are not allowed' });
      const string = (value, max = 5000) =>
        typeof value === 'string' ? value.slice(0, max) : null;
      const flow = input.flow ?? null,
        mucus = input.mucus ?? null;
      if (
        (flow && !['spotting', 'light', 'normal', 'heavy'].includes(flow)) ||
        (mucus &&
          !['dry', 'sticky', 'creamy', 'watery', 'stretchy'].includes(mucus))
      )
        return json(400, { error: 'Invalid observation' });
      const result = await legacyCycleWrite(db, userId, async (client) => {
        const { rows: [legacy] } = await client.query(
          'SELECT generation FROM cycle_sync_accounts WHERE user_id=(SELECT id FROM users WHERE cognito_sub=$1)',
          [userId],
        );
        if (Number(legacy?.generation ?? 0) > 0) return null;
        return client.query(
          `INSERT INTO cycle_day_entries (id, user_id, entry_date, kind, confirmed, flow, cervical_mucus, mood, symptoms, notes, diary, diary_style, reflection)
           SELECT $2, id, $3::date, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb FROM users WHERE cognito_sub = $1
           ON CONFLICT (user_id, entry_date) DO UPDATE SET kind=EXCLUDED.kind, confirmed=EXCLUDED.confirmed, flow=EXCLUDED.flow,
           cervical_mucus=EXCLUDED.cervical_mucus, mood=EXCLUDED.mood, symptoms=EXCLUDED.symptoms, notes=EXCLUDED.notes,
           diary=EXCLUDED.diary, diary_style=EXCLUDED.diary_style, reflection=EXCLUDED.reflection, updated_at=NOW()
           RETURNING id`,
          [
            userId,
            randomUUID(),
            input.date,
            input.kind ?? null,
            input.confirmed !== false,
            flow,
            mucus,
            string(input.mood, 200),
            string(input.symptoms),
            string(input.notes),
            string(input.diary, 20000),
            input.diaryStyle ? JSON.stringify(input.diaryStyle) : null,
            input.reflection ? JSON.stringify(input.reflection) : null,
          ],
        );
      });
      if (!result) return json(409, { error: 'APP_UPDATE_REQUIRED' });
      const { rows } = result;
      return rows.length
        ? json(200, { saved: true })
        : json(404, { error: 'Account not initialized' });
    } catch (error) {
      console.error('Cycle day request failed', {
        name: error.name,
        code: error.code,
      });
      return json(503, { error: 'Cycle day unavailable' });
    }
  }
  if (process.env.APP_ENV !== 'dev' || !path.endsWith('/db-test') || !['GET', 'POST'].includes(method))
    return json(404, { error: 'Not found' });
  try {
    const db = await pool();
    if (method === 'POST') {
      const id = randomUUID();
      await db.query(
        'INSERT INTO api_smoke_tests (id, user_id) VALUES ($1, $2)',
        [id, userId],
      );
      return json(201, { id, created: true });
    }
    const { rows } = await db.query(
      'SELECT id, created_at FROM api_smoke_tests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10',
      [userId],
    );
    return json(200, { records: rows });
  } catch (error) {
    console.error('Database smoke test failed', {
      name: error.name,
      code: error.code,
    });
    return json(503, { error: 'Database connection unavailable' });
  }
}
