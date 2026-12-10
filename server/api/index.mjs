import { compactSync } from './sync-retention.mjs';
import { LambdaClient, InvokeCommand } from '@aws-sdk/client-lambda';
import { requestDeletion, finishDeletion, hasDeletionRecord, claimPendingDeletion, lockAccountLifecycle } from './account-deletion.mjs';
import { receiveSupport, deliverSupport } from './support.mjs';
import { provisionAccount, accountForSubject, emailAccessKey, freeAccessFor, verifiedEmail } from './accounts.mjs';
import { isCalendarDate, parseResetRange } from './reset-range.mjs';
import {
  allowsDevelopmentBrowser,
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
import { handleCycleSync } from './cycle-sync.mjs';
import { cleanPasswordRecovery, handlePasswordRecovery, validNewPassword } from './password-recovery.mjs';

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
  if (result.FunctionError) throw new Error('External service unavailable');
  return JSON.parse(new TextDecoder().decode(result.Payload));
}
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
  if (event?.internalOperation === 'dev-account-reset' && !event.requestContext) {
    if (process.env.APP_ENV !== 'dev' || process.env.DB_NAME !== 'crimrhyth_dev' ||
        process.env.AWS_LAMBDA_FUNCTION_NAME !== 'crimrhyth-dev-api-handler')
      return json(403, { error: 'Dev reset unavailable' });
    const { action, source, cursor } = event;
    if (!['preview', 'enqueue'].includes(action) || !['pool', 'database'].includes(source) ||
        (cursor != null && (typeof cursor !== 'string' || cursor.length > 4096)) ||
        (action === 'enqueue' && event.confirmation !== 'DELETE ALL DEV USERS'))
      return json(400, { error: 'Invalid dev reset request' });

    try {
      const db = await rawPool();
      let identities;
      let next;
      if (source === 'pool') {
        ({ identities, next } = await relay('list-dev-reset-identities', { cursor: cursor ?? undefined }));
      } else {
        const { rows } = await db.query(
          'SELECT cognito_sub AS sub FROM users WHERE cognito_sub>$1 ORDER BY cognito_sub LIMIT 25',
          [cursor ?? ''],
        );
        identities = rows;
        next = rows.length === 25 ? rows.at(-1).sub : null;
      }
      if (action === 'enqueue') {
        for (const identity of identities) {
          if (!identity.sub) throw new Error('Missing dev identity subject');
          await requestDeletion(db, identity.sub, identity.username ?? null);
        }
      }
      return json(200, { count: identities.length, next });
    } catch (error) {
      console.error('Dev reset batch unavailable', { name: error.name, code: error.code });
      return json(503, { error: 'Dev reset batch unavailable' });
    }
  }
  if (
    event?.internalOperation === 'deletion-maintenance' &&
    !event.requestContext
  ) {
    const db = await rawPool();
    const subject = await claimPendingDeletion(db);
    if (!subject) return json(200, { processed: 0 });
    try {
      await finishDeletion(db, subject, deleteIdentity);
      return json(200, { processed: 1 });
    } catch (error) {
      console.error('Scheduled deletion deferred', { name: error.name, code: error.code });
      return json(503, { error: 'Deletion deferred' });
    }
  }
  if (
    event?.internalOperation === 'support-maintenance' &&
    !event.requestContext
  ) {
    const result = await deliverSupport(await rawPool(), async (message) =>
      relay('support', { message }),
    );
    await compactSync(await rawPool());
    const db = await rawPool();
    await cleanPasswordRecovery(db);
    await db.query('DELETE FROM auth_session_revocations WHERE expires_at<=NOW()');
    return json(200, result);
  }
  const method = event.requestContext?.http?.method;
  const path = event.rawPath ?? '';
  if (method === 'GET' && path.endsWith('/health'))
    return json(200, { status: 'ok' });
  // Internal database health check. API Gateway's catch-all route still requires Cognito JWT.
  // GitHub Actions invokes this directly with IAM; no public unauthenticated DB route is created.
  if (method === 'GET' && path === '/db-health') {
    try {
      const db = await rawPool();
      const result = await db.query("SELECT current_user = 'crimson_api_runtime' AS restricted");
      const restricted = result.rows[0]?.restricted === true;
      return json(restricted ? 200 : 503, {
        status: restricted ? 'ok' : 'unavailable',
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
      if (event.isBase64Encoded || typeof event.body !== 'string' || event.body.length > 4096) throw new Error();
      body = JSON.parse(event.body);
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    } catch {
      return json(400, { error: 'Invalid password reset request.' });
    }
    const started = Date.now();
    try {
      const result = await handlePasswordRecovery({
        action: recovery, body, ip: event.requestContext.http.sourceIp ?? 'unknown',
        db: await rawPool(), secret: await freeAccessKey(),
        lookup: (email, purpose) => relay('recovery-lookup', { email, purpose }),
        send: async (message) => {
          await new LambdaClient({ maxAttempts: 1 }).send(new InvokeCommand({
            FunctionName: process.env.EXTERNAL_RELAY_NAME,
            InvocationType: 'Event',
            Payload: Buffer.from(JSON.stringify({ operation: 'recovery-email', ...message })),
          }));
        },
        setPassword: (username, sub, email, password, purpose) =>
          relay('recovery-complete', { username, sub, email, password, purpose }),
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
      return json(403, { error: 'Account is unavailable' });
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
      `SELECT 1 FROM auth_session_revocations WHERE token_family=$1 AND expires_at>NOW()
       UNION ALL
       SELECT 1 FROM auth_password_reset_cutoffs WHERE cognito_sub IN ($2,$4)
         AND ($3::bigint IS NULL OR $3 <= EXTRACT(EPOCH FROM reset_at))
       LIMIT 1`,
      [tokenFamily ?? null, authSubject, authTime, userId],
    );
    if (ended.rows.length) return json(401, { error: 'Session ended. Sign in again.' });
    if (method === 'POST' && path.endsWith('/auth/sign-out')) {
      if (!tokenFamily) return json(409, { error: 'This session cannot be revoked by the API.' });
      // Retain for the maximum Cognito refresh lifetime configured for this client.
      await db.query(
        "INSERT INTO auth_session_revocations(token_family,expires_at) VALUES($1,NOW()+INTERVAL '31 days') ON CONFLICT(token_family) DO NOTHING",
        [tokenFamily],
      );
      return json(200, { signedOut: true });
    }
  } catch {
    return json(503, { error: 'Unable to verify your session.' });
  }
  if (method === 'POST' && path.endsWith('/auth/add-google-password')) {
    const now = Math.floor(Date.now() / 1000);
    const email = typeof tokenClaims.email === 'string' ? tokenClaims.email.trim().toLowerCase() : '';
    const username = tokenClaims['cognito:username'];
    if (typeof username !== 'string' || !/^google_/i.test(username) ||
        !authTime || authTime > now || now - authTime > 300 ||
        !verifiedEmail(tokenClaims.email_verified) || !email.endsWith('@gmail.com')) {
      return json(403, { error: 'A recently verified Google sign-in is required.' });
    }
    let input;
    try {
      if (event.isBase64Encoded || typeof event.body !== 'string' || event.body.length > 4096)
        return json(400, { error: 'Invalid password setup request.' });
      input = JSON.parse(event.body);
    } catch {
      return json(400, { error: 'Invalid password setup request.' });
    }
    if (!validNewPassword(input?.password)) return json(422, { error: 'Invalid password.' });

    let client;
    try {
      client = await (await rawPool()).connect();
      await client.query('BEGIN');
      await lockAccountLifecycle(client, userId);
      if (await hasDeletionRecord(client, authSubject) || await hasDeletionRecord(client, userId)) {
        await client.query('ROLLBACK');
        return json(403, { error: 'Account is unavailable.' });
      }
      const result = await relay('add-google-password', { sub: authSubject, username, email, password: input.password });
      await client.query('COMMIT');
      if (result.updated) return json(200, { updated: true });
      if (result.invalidPassword) return json(422, { error: 'Invalid password.' });
      if (result.alreadyHasPassword) return json(409, { error: 'Account already has a password.' });
      return json(403, { error: 'This Google identity cannot add a password.' });
    } catch (error) {
      await client?.query('ROLLBACK').catch(() => {});
      console.error('Google password setup unavailable', { name: error.name, code: error.code });
      return json(503, { error: 'Password setup is temporarily unavailable.' });
    } finally {
      client?.release();
    }
  }
  let paidDb;
  const pool = async () => paidDb ?? (await rawPool());
  const claims = event.requestContext.authorizer.jwt.claims;
  const verifyAccess = async () => {
    if (!verifiedEmail(claims.email_verified))
      throw new Error('Verified email required');
    const developmentBrowser = allowsDevelopmentBrowser(
      event,
      process.env.APP_ENV,
      process.env.DEV_BROWSER_BYPASS,
    );
    let apiKey;
    if (!developmentBrowser && process.env.REVENUECAT_SECRET_ARN) {
      try {
        const secret = await secrets.send(
          new GetSecretValueCommand({
            SecretId: process.env.REVENUECAT_SECRET_ARN,
          }),
        );
        apiKey = JSON.parse(secret.SecretString).apiKey;
      } catch {
        /* Free-access deadline is still authoritative if billing is temporarily unavailable. */
      }
    }
    return verifyAndSaveAccess({
      db: await rawPool(),
      userId: authSubject,
      email: claims.email,
      username: claims['cognito:username'],
      emailVerified: claims.email_verified,
      identities: claims.identities,
      apiKey,
      environment: process.env.APP_ENV,
      developmentBrowser,
      freeAccessKey: await freeAccessKey(),
      billingVerifier: process.env.EXTERNAL_RELAY_NAME
        ? (billingId) => relay('billing', { billingId })
        : undefined,
    });
  };
  if (method === 'POST' && path.endsWith('/billing/choose-later')) {
    try {
      const access = await verifyAccess();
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
  if (method === 'GET' && path.endsWith('/billing/status')) {
    try {
      const access = await verifyAccess();
      const consent = await (await rawPool()).query('SELECT terms_version FROM users WHERE cognito_sub=$1', [userId]);
      access.termsAccepted = consent.rows[0]?.terms_version === '2026-12-02';
      return json(200, {
        ...access,
        ...issueOfflineAccess(
          access,
          authSubject,
          event.queryStringParameters?.device,
          await freeAccessKey(),
        ),
      });
    } catch {
      return json(503, {
        error: 'Unable to verify subscription. Please try again.',
      });
    }
  }
  if (method === 'POST' && path.endsWith('/users/me/terms')) {
    let input;
    try { input = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'Invalid JSON' }); }
    if (input?.agree !== true || input.version !== '2026-12-02') return json(400, { error: 'TERMS_ACCEPTANCE_REQUIRED' });
    try {
      const db = await rawPool();
      const result = await db.query('UPDATE users SET terms_version=$2, terms_accepted_at=NOW() WHERE cognito_sub=$1 RETURNING id', [userId, input.version]);
      return result.rowCount ? json(200, { accepted: true }) : json(404, { error: 'Account not initialized' });
    } catch (error) { console.error('Terms acceptance unavailable', { name: error.name, code: error.code }); return json(503, { error: 'Terms acceptance could not be saved' }); }
  }
  const consentExempt = path.endsWith('/users/me/sync') || path.endsWith('/users/me/terms') || path.endsWith('/billing/status') || path.endsWith('/auth/sign-out') || (method === 'DELETE' && path.endsWith('/users/me'));
  if (!consentExempt) {
    try {
      const result = await (await rawPool()).query('SELECT terms_version FROM users WHERE cognito_sub=$1', [userId]);
      if (result.rows[0]?.terms_version !== '2026-12-02') return json(403, { error: 'TERMS_REQUIRED' });
    } catch { return json(503, { error: 'Unable to verify terms acceptance' }); }
  }
  if (isPaidRoute(path)) {
    try {
      if (!(await verifyAccess()).active)
        return json(402, { error: 'SUBSCRIPTION_REQUIRED' });
      paidDb = entitledPool(await rawPool(), userId, process.env.APP_ENV);
    } catch {
      return json(503, {
        error: 'Subscription verification unavailable. Please try again.',
      });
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
  // A migrated account has exactly one write protocol. Old apps must update.
  if (
    (method === 'PUT' || method === 'PATCH' || method === 'POST') &&
    /\/(cycle|users\/me\/preferences)(\/|$)/.test(path)
  ) {
    const migrated = await (
      await rawPool()
    ).query(
      'SELECT 1 FROM sync_accounts WHERE user_id=(SELECT id FROM users WHERE cognito_sub=$1)',
      [userId],
    );
    if (migrated.rows.length)
      return json(409, { error: 'APP_UPDATE_REQUIRED' });
  }
  if (method === 'GET' && path.endsWith('/users/me/export')) {
    const db = await rawPool();
    const docs = await db.query(
      'SELECT key,value,revision FROM sync_documents WHERE user_id=(SELECT id FROM users WHERE cognito_sub=$1) ORDER BY key',
      [userId],
    );
    const legacy = await db.query(
      'SELECT entry_date,kind,confirmed,flow,cervical_mucus,mood,symptoms,notes,diary,diary_style,reflection FROM cycle_day_entries WHERE user_id=(SELECT id FROM users WHERE cognito_sub=$1) AND deleted_at IS NULL',
      [userId],
    );
    return json(200, {
      exportedAt: new Date().toISOString(),
      documents: docs.rows,
      legacyRecords: legacy.rows,
      account:
        (
          await db.query(
            'SELECT email,display_name,avatar,created_at FROM users WHERE cognito_sub=$1',
            [userId],
          )
        ).rows[0] ?? null,
      cycleProfile:
        (
          await db.query(
            'SELECT last_period_start,last_ovulation_date,pregnancy_intent,cycle_length_days,period_length_days,ovulation_day,prediction_start,use_custom_lengths,predictions_enabled FROM cycle_profiles WHERE user_id=(SELECT id FROM users WHERE cognito_sub=$1)',
            [userId],
          )
        ).rows[0] ?? null,
      preferences:
        (
          await db.query(
            'SELECT theme FROM user_preferences WHERE user_id=(SELECT id FROM users WHERE cognito_sub=$1)',
            [userId],
          )
        ).rows[0] ?? null,
      supportRequests: (
        await db.query(
          'SELECT category,message,reply_email,status,created_at FROM support_messages WHERE cognito_sub=$1 ORDER BY created_at',
          [userId],
        )
      ).rows,
    });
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
      if (!verifiedEmail(claims.email_verified))
        return json(403, { error: 'Verify your email before continuing.' });
      let input = {};
      try { input = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'Invalid JSON' }); }
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const secret = await freeAccessKey();
        if (!secret) throw new Error('Account lifecycle key unavailable');
        const { user, created, blocked } = await provisionAccount(client, claims, secret);
        if (blocked) {
          await client.query('COMMIT');
          return json(409, { error: 'There was a problem creating your account.' });
        }
        const acceptedCurrentTerms = input?.termsAccepted === true && input.termsVersion === '2026-12-02';
        if (acceptedCurrentTerms) await client.query('UPDATE users SET terms_version=$2, terms_accepted_at=COALESCE(terms_accepted_at,NOW()) WHERE cognito_sub=$1', [user.cognito_sub, input.termsVersion]);
        await freeAccessFor(client, user, claims, secret);
        const consent = await client.query('SELECT terms_version FROM users WHERE cognito_sub=$1', [user.cognito_sub]);
        await client.query('COMMIT');
        return json(200, {
          user: {
            id: user.id,
            display_name: user.display_name,
            created_at: user.created_at,
            billing_id: user.billing_id,
          },
          created,
          termsAccepted: consent.rows[0]?.terms_version === '2026-12-02',
        });
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw error;
      } finally {
        client.release();
      }
    } catch (error) {
      if (error.code === 'ACCOUNT_LINK_CONFLICT') return json(409, { error: 'There was a problem creating your account.' });
      if (error.code === 'TERMS_REQUIRED') return json(428, { error: 'TERMS_REQUIRED' });
      console.error('User sync failed', { name: error.name, code: error.code });
      return json(503, { error: 'Account sync temporarily unavailable' });
    }
  }
  if (method === 'GET' && path.endsWith('/users/me')) {
    try {
      const db = await pool();
      const { rows } = await db.query(
        'SELECT id, email, avatar, created_at FROM users WHERE cognito_sub = $1',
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
    const now = Math.floor(Date.now() / 1000);
    const authenticatedAt = Number(claims.auth_time);
    if (!Number.isFinite(authenticatedAt) || authenticatedAt < now - 300 || authenticatedAt > now + 30)
      return json(403, { error: 'Sign in again before deleting your account.' });
    let db;
    try {
      db = await rawPool();
      const secret = await freeAccessKey();
      if (!secret) throw new Error('Account lifecycle key unavailable');
      await requestDeletion(
        db, authSubject, typeof claims['cognito:username'] === 'string' ? claims['cognito:username'] : null,
        (email) => emailAccessKey(email, secret),
      );
    } catch (error) {
      console.error('Account deletion request failed', { name: error.name });
      return json(503, { error: 'Deletion could not be confirmed. Try again.' });
    }
    try {
      await finishDeletion(db, authSubject, deleteIdentity);
      return json(200, { deleted: true });
    } catch (error) {
      console.error('Account deletion pending', { name: error.name });
      return json(202, { deleted: false, pending: true });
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
      const { rows } = await db.query(
        `INSERT INTO user_preferences(user_id,theme)
        SELECT id,$2 FROM users WHERE cognito_sub=$1
        ON CONFLICT(user_id) DO UPDATE SET theme=EXCLUDED.theme,updated_at=NOW() RETURNING theme`,
        [userId, input.theme],
      );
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
      // Older app versions cannot bypass reset generations and resurrect deleted entries.
      const legacy = await db.query(
        'SELECT generation FROM cycle_sync_accounts WHERE user_id=(SELECT id FROM users WHERE cognito_sub=$1)',
        [userId],
      );
      if (legacy.rows.length && Number(legacy.rows[0].generation) > 0)
        return json(409, {
          error: 'Please update Crimson Rhythm to synchronize cycle data',
        });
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
      const { rows } = await db.query(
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
