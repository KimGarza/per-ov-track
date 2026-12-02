import { provisionAccount, freeAccessFor, verifiedEmail } from './accounts.mjs';
import { parseResetRange } from './reset-range.mjs';
import { allowsDevelopmentBrowser, entitledPool, isPaidRoute, verifyAndSaveAccess } from './subscription-access.mjs';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager';
import pg from 'pg';
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import { CognitoIdentityProviderClient, AdminDeleteUserCommand, ListUsersCommand } from '@aws-sdk/client-cognito-identity-provider';
import { applyMigrations } from './migrate.mjs';
import { handleCycleSync } from './cycle-sync.mjs';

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
      const result = await secrets.send(new GetSecretValueCommand({ SecretId: process.env.DB_SECRET_ARN }));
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
    })().catch(err => { poolPromise = undefined; throw err; });
  }
  return poolPromise;
}
let freeAccessKeyPromise;
async function freeAccessKey() {
  if (!process.env.FREE_ACCESS_SECRET_ARN) return undefined;
  if (!freeAccessKeyPromise) freeAccessKeyPromise = secrets.send(new GetSecretValueCommand({ SecretId: process.env.FREE_ACCESS_SECRET_ARN }))
    .then(result => JSON.parse(result.SecretString).key).catch(error => { freeAccessKeyPromise=undefined; throw error; });
  return freeAccessKeyPromise;
}
export async function handler(event) {
  // Browsers send preflight without bearer credentials. API Gateway owns CORS headers.
  if (event?.requestContext?.http?.method === 'OPTIONS') {
    return { statusCode: 204, headers: { 'cache-control': 'no-store' }, body: '' };
  }
  // Direct IAM-authorized Lambda invoke only; HTTP requests always have requestContext.
  if (event?.internalOperation === 'migrate' && !event.requestContext) {
    try { return json(200, await applyMigrations(await rawPool())); }
    catch (error) { console.error('Schema migration failed', { code: error.code, name: error.name }); return json(503, { error: 'Migration failed' }); }
  }
  const method = event.requestContext?.http?.method;
  const path = event.rawPath ?? '';
  if (method === 'GET' && path.endsWith('/health')) return json(200, { status: 'ok' });
  // Internal database health check. API Gateway's catch-all route still requires Cognito JWT.
  // GitHub Actions invokes this directly with IAM; no public unauthenticated DB route is created.
  if (method === 'GET' && path === '/db-health') {
    try {
      const db = await rawPool();
      const result = await db.query('SELECT 1 AS connected');
      return json(result.rows[0]?.connected === 1 ? 200 : 503, {
        status: result.rows[0]?.connected === 1 ? 'ok' : 'unavailable',
      });
    } catch (error) {
      console.error('Private database health check failed', { name: error.name, code: error.code });
      return json(503, { status: 'unavailable' });
    }
  }
  const userId = event.requestContext?.authorizer?.jwt?.claims?.sub;
  if (!userId) return json(401, { error: 'Authentication required' });
  const tokenClaims = event.requestContext.authorizer.jwt.claims;
  const tokenFamily = tokenClaims.origin_jti ?? tokenClaims.jti;
  if (tokenFamily) {
    try {
      const db = await rawPool();
      if ((await db.query('SELECT 1 FROM auth_session_revocations WHERE token_family=$1 AND expires_at>NOW()',[tokenFamily])).rows.length) return json(401,{ error: 'Session ended. Sign in again.' });
      if (method === 'POST' && path.endsWith('/auth/sign-out')) {
        // Retain for the maximum Cognito refresh lifetime configured for this client.
        await db.query("INSERT INTO auth_session_revocations(token_family,expires_at) VALUES($1,NOW()+INTERVAL '31 days') ON CONFLICT(token_family) DO NOTHING",[tokenFamily]);
        return json(200,{ signedOut: true });
      }
    } catch { return json(503,{ error: 'Unable to verify your session.' }); }
  }
  let paidDb;
  const pool = async () => paidDb ?? await rawPool();
  const claims = event.requestContext.authorizer.jwt.claims;
  const verifyAccess = async () => {
    if (!verifiedEmail(claims.email_verified)) throw new Error('Verified email required');
    const developmentBrowser = allowsDevelopmentBrowser(event, process.env.APP_ENV, process.env.DEV_BROWSER_BYPASS);
    let apiKey;
    if (!developmentBrowser && process.env.REVENUECAT_SECRET_ARN) {
      try {
        const secret = await secrets.send(new GetSecretValueCommand({ SecretId: process.env.REVENUECAT_SECRET_ARN }));
        apiKey=JSON.parse(secret.SecretString).apiKey;
      } catch { /* Free-access deadline is still authoritative if billing is temporarily unavailable. */ }
    }
    return verifyAndSaveAccess({ db: await rawPool(), userId, email: claims.email, emailVerified: claims.email_verified,
      identities: claims.identities, apiKey, environment: process.env.APP_ENV,
      developmentBrowser, freeAccessKey: await freeAccessKey() });
  };
  if (method === 'POST' && path.endsWith('/billing/choose-later')) {
    try {
      const access = await verifyAccess();
      if (!access.active) return json(402, { error: 'SUBSCRIPTION_REQUIRED' });
      await (await rawPool()).query('UPDATE users SET plan_prompt_seen=true WHERE cognito_sub=$1',[userId]);
      return json(200, { ...access, planPromptSeen: true });
    } catch { return json(503, { error: 'Unable to check access. Please try again.' }); }
  }
  if (method === 'GET' && path.endsWith('/billing/status')) {
    try { return json(200, await verifyAccess()); }
    catch { return json(503, { error: 'Unable to verify subscription. Please try again.' }); }
  }
  if (isPaidRoute(path)) {
    try {
      if (!(await verifyAccess()).active) return json(402, { error: 'SUBSCRIPTION_REQUIRED' });
      paidDb = entitledPool(await rawPool(), userId, process.env.APP_ENV);
    } catch { return json(503, { error: 'Subscription verification unavailable. Please try again.' }); }
  }
  if (method === 'POST' && path.endsWith('/support/messages')) {
    const categories = ['Feedback', 'Technical issue', 'Account issue', 'Billing', 'Other'];
    let input;
    try { input = JSON.parse(event.body || '{}'); } catch { return json(400, { error: 'Invalid message' }); }
    if (!input || typeof input !== 'object' || !categories.includes(input.category) || typeof input.message !== 'string' || input.message.trim().length < 1 || input.message.length > 4000) return json(400, { error: 'Select a topic and write a message (up to 4000 characters).' });
    try {
      const db = await pool();
      const user = await db.query('SELECT email FROM users WHERE cognito_sub=$1', [userId]);
      const email = user.rows[0]?.email ?? '';
      const messageId = randomUUID();
      // Persist before delivery so support requests are not lost when SES fails.
      await db.query('INSERT INTO support_messages(id,cognito_sub,category,message,reply_email,status) VALUES($1,$2,$3,$4,$5,$6)', [messageId,userId,input.category,input.message.trim(),email,'pending']);
      try {
        await emailClient.send(new SendEmailCommand({
          FromEmailAddress: process.env.SUPPORT_SENDER_EMAIL,
          Destination: { ToAddresses: ['support@crimsonrhythm.app'] },
          ReplyToAddresses: email ? [email] : undefined,
          Content: { Simple: { Subject: { Data: `Crimson Rhythm support: ${input.category}` }, Body: { Text: { Data: `Reference: ${messageId}\nCategory: ${input.category}\nReply email: ${email}\n\n${input.message.trim()}` } } } },
        }));
        await db.query("UPDATE support_messages SET status='sent',sent_at=NOW() WHERE id=$1", [messageId]);
      } catch (error) {
        console.error('Support email delivery pending', { code: error.code, name: error.name });
        return json(503, { error: 'Message saved but email delivery is pending. Please contact support if urgent.' });
      }
      return json(200, { sent: true });
    } catch (error) {
      console.error('Support submission failed', { code: error.code, name: error.name });
      return json(503, { error: 'Unable to send support request' });
    }
  }
  if (method === 'POST' && path.endsWith('/users/me/sync')) {
    try {
      const claims = event.requestContext.authorizer.jwt.claims;
      const db = await pool();
      if (!verifiedEmail(claims.email_verified)) return json(403, { error: 'Verify your email before continuing.' });
      const client = await db.connect();
      try {
        await client.query('BEGIN');
        const { user, created } = await provisionAccount(client, claims);
        await freeAccessFor(client,user,claims,await freeAccessKey());
        await client.query('COMMIT');
        return json(200, { user: { id: user.id, display_name: user.display_name, created_at: user.created_at, billing_id: user.billing_id }, created });
      } catch (error) { await client.query('ROLLBACK').catch(()=>{}); throw error; }
      finally { client.release(); }
    } catch (error) {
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
      return rows.length ? json(200, { user: rows[0] }) : json(404, { error: 'Account not initialized' });
    } catch (error) {
      console.error('Account fetch failed', { name: error.name, code: error.code });
      return json(503, { error: 'Account unavailable' });
    }
  }
  if (method === 'DELETE' && path.endsWith('/users/me')) {
    let client;
    try {
      const db = await pool();
      client = await db.connect();
      await client.query('BEGIN');
      // Database removal is prepared first. Cognito deletion occurs only once
      // the database cascade is known to succeed.
      await client.query('DELETE FROM users WHERE cognito_sub=$1', [userId]);
      const identity = await cognito.send(new ListUsersCommand({ UserPoolId: process.env.COGNITO_USER_POOL_ID, Filter: `sub = "${userId}"`, Limit: 2 }));
      if (identity.Users?.length !== 1 || !identity.Users[0].Username) throw new Error('Cognito identity could not be resolved');
      await cognito.send(new AdminDeleteUserCommand({ UserPoolId: process.env.COGNITO_USER_POOL_ID, Username: identity.Users[0].Username }));
      await client.query('COMMIT');
      return json(200, { deleted: true });
    } catch (error) {
      if (client) await client.query('ROLLBACK').catch(() => {});
      console.error('Account deletion failed', { code: error.code, name: error.name });
      return json(503, { error: 'Account deletion could not be completed. Please contact support if the account is no longer accessible.' });
    } finally { client?.release(); }
  }
  if (method === 'PATCH' && path.endsWith('/users/me')) {
    try {
      const input = JSON.parse(event.body || '{}');
      if (input.avatar != null && !['flower','dove','heart','cross','sun','leaf'].includes(input.avatar)) return json(400, { error: 'Unknown avatar' });
      const db = await pool();
      const { rows } = await db.query(
        'UPDATE users SET avatar = $1, updated_at = NOW() WHERE cognito_sub = $2 RETURNING avatar, email',
        [input.avatar ?? null, userId],
      );
      return rows.length ? json(200, { user: rows[0] }) : json(404, { error: 'Account not initialized' });
    } catch (error) { if (error.code === '23505') return json(409, { error: 'Username already taken' }); console.error('Account update failed', { code: error.code }); return json(503, { error: 'Account update unavailable' }); }
  }
  if (path.endsWith('/cycle/sync') && ['GET','POST'].includes(method)) {
    const input = method === 'GET' ? { since: Number(event.queryStringParameters?.since ?? 0), after: event.queryStringParameters?.after } : JSON.parse(event.body || '{}');
    return handleCycleSync(await pool(), userId, method, input);
  }
  if (path.endsWith('/users/me/preferences') && ['GET','PUT'].includes(method)) {
    try {
      const db = await pool();
      if (method === 'GET') {
        const { rows } = await db.query('SELECT theme FROM user_preferences WHERE user_id=(SELECT id FROM users WHERE cognito_sub=$1)', [userId]);
        return json(200, { preferences: rows[0] ?? null });
      }
      const input = JSON.parse(event.body || '{}');
      if (!['grace','petal','burgundy','sanctuary'].includes(input.theme)) return json(400, { error: 'Unknown theme' });
      const { rows } = await db.query(`INSERT INTO user_preferences(user_id,theme)
        SELECT id,$2 FROM users WHERE cognito_sub=$1
        ON CONFLICT(user_id) DO UPDATE SET theme=EXCLUDED.theme,updated_at=NOW() RETURNING theme`, [userId,input.theme]);
      return rows.length ? json(200, { preferences: rows[0] }) : json(404, { error: 'Account unavailable' });
    } catch (error) { console.error('Preferences unavailable', { code: error.code }); return json(503, { error: 'Preferences unavailable' }); }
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
        const user = await client.query('SELECT id FROM users WHERE cognito_sub=$1', [userId]);
        if (!user.rows.length) throw new Error('Account unavailable');
        const uid = user.rows[0].id;
        await client.query('INSERT INTO cycle_sync_accounts(user_id) VALUES($1) ON CONFLICT DO NOTHING', [uid]);
        const state = await client.query('SELECT revision,generation FROM cycle_sync_accounts WHERE user_id=$1 FOR UPDATE', [uid]);
        const revision = Number(state.rows[0].revision) + 1;
        await client.query('UPDATE cycle_sync_accounts SET revision=$2,generation=generation+1,reset_from=$3,reset_to=$4 WHERE user_id=$1', [uid,revision,from,through]);
        await client.query(
          scope === 'all'
            ? 'UPDATE cycle_day_entries SET kind=NULL,flow=NULL,cervical_mucus=NULL,mood=NULL,symptoms=NULL,notes=NULL,diary=NULL,diary_style=NULL,reflection=NULL,deleted_at=NOW(),sync_revision=$2 WHERE user_id=$1'
            : 'UPDATE cycle_day_entries SET kind=NULL,flow=NULL,cervical_mucus=NULL,mood=NULL,symptoms=NULL,notes=NULL,diary=NULL,diary_style=NULL,reflection=NULL,deleted_at=NOW(),sync_revision=$4 WHERE user_id=$1 AND entry_date BETWEEN $2::date AND $3::date',
          scope === 'all' ? [uid,revision] : [uid,from,through,revision],
        );
        if (scope === 'all') {
          await client.query('DELETE FROM cycle_profiles WHERE user_id = (SELECT id FROM users WHERE cognito_sub = $1)', [userId]);
        }
        await client.query('COMMIT');
        return json(200, { reset: true, generation: Number(state.rows[0].generation)+1, revision });
      } catch (error) { await client.query('ROLLBACK'); throw error; }
      finally { client.release(); }
    } catch (error) { console.error('Cycle reset failed', { code: error.code }); return json(503, { error: 'Cycle reset unavailable' }); }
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
      const validDate = value => value == null || (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) && value <= new Date().toISOString().slice(0, 10));
      if (!validDate(input.predictionStart) || !validDate(input.lastPeriodStart) || !validDate(input.lastOvulation) || (input.pregnancyIntent != null && !allowed.includes(input.pregnancyIntent))) return json(400, { error: 'Invalid cycle profile' });
      const length = input.cycleLength ?? 28, periodLength = input.periodLength ?? 5;
      if (!Number.isInteger(length) || length < 21 || length > 45 || !Number.isInteger(periodLength) || periodLength < 1 || periodLength > 10) return json(400, { error: 'Invalid cycle lengths' });
      const ovulationDay = input.ovulationDay ?? length - 13;
      if (!Number.isInteger(ovulationDay) || ovulationDay < 1 || ovulationDay > length || (input.useCustomLengths != null && typeof input.useCustomLengths !== 'boolean') || (input.predictionsEnabled != null && typeof input.predictionsEnabled !== 'boolean')) return json(400, { error: 'Invalid prediction settings' });
      const { rows } = await db.query(
        `INSERT INTO cycle_profiles (user_id, onboarding_completed_at, last_period_start, last_ovulation_date, pregnancy_intent, cycle_length_days, period_length_days,ovulation_day,prediction_start,use_custom_lengths,predictions_enabled)
         SELECT id, NOW(), $2::date, $3::date, $4, $5, $6,$7,$8::date,$9,$10 FROM users WHERE cognito_sub = $1
         ON CONFLICT (user_id) DO UPDATE SET onboarding_completed_at = NOW(), last_period_start = EXCLUDED.last_period_start,
           last_ovulation_date = EXCLUDED.last_ovulation_date, pregnancy_intent = EXCLUDED.pregnancy_intent,
           cycle_length_days = EXCLUDED.cycle_length_days, period_length_days = EXCLUDED.period_length_days, ovulation_day=EXCLUDED.ovulation_day,prediction_start=EXCLUDED.prediction_start,use_custom_lengths=EXCLUDED.use_custom_lengths,predictions_enabled=EXCLUDED.predictions_enabled, updated_at = NOW()
         RETURNING user_id`,
        [userId, input.lastPeriodStart ?? null, input.lastOvulation ?? null, input.pregnancyIntent ?? null, length, periodLength, ovulationDay,input.predictionStart ?? null,input.useCustomLengths ?? false,input.predictionsEnabled ?? null],
      );
      return rows.length ? json(200, { saved: true }) : json(404, { error: 'Account not initialized' });
    } catch (error) {
      console.error('Cycle profile request failed', { name: error.name, code: error.code });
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
      const legacy = await db.query('SELECT generation FROM cycle_sync_accounts WHERE user_id=(SELECT id FROM users WHERE cognito_sub=$1)', [userId]);
      if (legacy.rows.length && Number(legacy.rows[0].generation) > 0) return json(409, { error: 'Please update Crimson Rhythm to synchronize cycle data' });
      const input = JSON.parse(event.body || '{}');
      if (typeof input.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(input.date) || Number.isNaN(Date.parse(input.date)) || ![null, 'menstrual', 'ovulation'].includes(input.kind ?? null)) return json(400, { error: 'Invalid day entry' });
      if (input.date > new Date().toISOString().slice(0, 10)) return json(400, { error: 'Future entries are not allowed' });
      const string = (value, max = 5000) => typeof value === 'string' ? value.slice(0, max) : null;
      const flow = input.flow ?? null, mucus = input.mucus ?? null;
      if (flow && !['spotting','light','normal','heavy'].includes(flow) || mucus && !['dry','sticky','creamy','watery','stretchy'].includes(mucus)) return json(400, { error: 'Invalid observation' });
      const { rows } = await db.query(
        `INSERT INTO cycle_day_entries (id, user_id, entry_date, kind, confirmed, flow, cervical_mucus, mood, symptoms, notes, diary, diary_style, reflection)
         SELECT $2, id, $3::date, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb FROM users WHERE cognito_sub = $1
         ON CONFLICT (user_id, entry_date) DO UPDATE SET kind=EXCLUDED.kind, confirmed=EXCLUDED.confirmed, flow=EXCLUDED.flow,
         cervical_mucus=EXCLUDED.cervical_mucus, mood=EXCLUDED.mood, symptoms=EXCLUDED.symptoms, notes=EXCLUDED.notes,
         diary=EXCLUDED.diary, diary_style=EXCLUDED.diary_style, reflection=EXCLUDED.reflection, updated_at=NOW()
         RETURNING id`,
        [userId, randomUUID(), input.date, input.kind ?? null, input.confirmed !== false, flow, mucus, string(input.mood, 200), string(input.symptoms), string(input.notes), string(input.diary, 20000), input.diaryStyle ? JSON.stringify(input.diaryStyle) : null, input.reflection ? JSON.stringify(input.reflection) : null],
      );
      return rows.length ? json(200, { saved: true }) : json(404, { error: 'Account not initialized' });
    } catch (error) {
      console.error('Cycle day request failed', { name: error.name, code: error.code });
      return json(503, { error: 'Cycle day unavailable' });
    }
  }
  if (!path.endsWith('/db-test') || !['GET', 'POST'].includes(method)) return json(404, { error: 'Not found' });
  try {
    const db = await pool();
    // Development-only smoke test: no user-entered data or private cycle information.
    await db.query(`CREATE TABLE IF NOT EXISTS api_smoke_tests (
      id UUID PRIMARY KEY, user_id TEXT NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    if (method === 'POST') {
      const id = randomUUID();
      await db.query('INSERT INTO api_smoke_tests (id, user_id) VALUES ($1, $2)', [id, userId]);
      return json(201, { id, created: true });
    }
    const { rows } = await db.query(
      'SELECT id, created_at FROM api_smoke_tests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 10',
      [userId],
    );
    return json(200, { records: rows });
  } catch (error) {
    console.error('Database smoke test failed', { name: error.name, code: error.code });
    return json(503, { error: 'Database connection unavailable' });
  }
}
