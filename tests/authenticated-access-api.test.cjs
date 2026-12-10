const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
test('actual API enforces choose-later deadline, ignores client access flags, and rejects signed-out token families', async () => {
  const deletion = await import('../server/api/account-deletion.mjs');
  const accounts = await import('../server/api/accounts.mjs');
  const offline = await import('../server/api/offline-access.mjs');
  const access = await import('../server/api/subscription-access.mjs');
  const db = new PGlite();
  try {
    const dir = path.join(__dirname, '../server/api/migrations');
    for (const name of fs
      .readdirSync(dir)
      .filter((n) => n.endsWith('.sql'))
      .sort())
      await db.exec(fs.readFileSync(path.join(dir, name), 'utf8'));
    const adapter = {
      query: db.query.bind(db),
      connect: async () => ({ query: db.query.bind(db), release() {} }),
    };
    class Secrets {
      async send() {
        return {
          SecretString: JSON.stringify({
            key: 'abcdefghijklmnopqrstuvwxyz1234567890',
          }),
        };
      }
    }
    class EmptyClient {}
    const source = fs
      .readFileSync(path.join(__dirname, '../server/api/index.mjs'), 'utf8')
      .replace(/^import[\s\S]*?;\n/gm, '')
      .replaceAll(
        'import.meta.url',
        JSON.stringify('file:///fixture/index.mjs'),
      )
      .replace('export async function handler', 'async function handler');
    const passwordSetup = [];
    const context = {
      relayFixture: async (operation, payload) => {
        if (operation !== 'add-google-password') throw new Error('Unexpected relay operation');
        passwordSetup.push(payload);
        return { updated: true };
      },
      ...accounts,
      ...deletion,
      ...access,
      ...offline,
      compactSync: async () => {},
      deliverSupport: async () => ({ sent: 0 }),
      ...(await import('../server/api/password-recovery.mjs')),
      SecretsManagerClient: Secrets,
      SESv2Client: EmptyClient,
      LambdaClient: EmptyClient,
      CognitoIdentityProviderClient: EmptyClient,
      GetSecretValueCommand: class {},
      process: {
        env: { APP_ENV: 'prod', FREE_ACCESS_SECRET_ARN: 'fixture-key' },
      },
      console,
      fixtureDb: adapter,
    };
    vm.createContext(context);
    vm.runInContext(
      source + '\nrawPool=async()=>fixtureDb;relay=relayFixture;globalThis.invoke=handler;',
      context,
    );
    const invoke = (method, route, claims = {}, body = {}) =>
      context.invoke({
        rawPath: '/prod' + route,
        body: JSON.stringify(body),
        requestContext: {
          http: { method },
          authorizer: {
            jwt: {
              claims: {
                sub: 'api-user',
                email: 'kim@example.test',
                email_verified: 'true',
                origin_jti: 'session-one',
                token_use: 'id',
                ...claims,
              },
            },
          },
        },
      });
    const reset = { internalOperation: 'dev-account-reset', action: 'enqueue', source: 'database', confirmation: 'DELETE ALL DEV USERS' };
    assert.equal((await context.invoke(reset)).statusCode, 403);
    Object.assign(context.process.env, {
      APP_ENV: 'dev', DB_NAME: 'crimrhyth_dev', AWS_LAMBDA_FUNCTION_NAME: 'crimrhyth-dev-api-handler',
    });
    assert.equal((await context.invoke({ ...reset, confirmation: 'incorrect' })).statusCode, 400);
    assert.equal((await context.invoke({ ...reset, requestContext: { http: { method: 'POST' } } })).statusCode, 401);
    assert.equal((await context.invoke({ ...reset, action: 'preview' })).statusCode, 200);
    context.process.env.APP_ENV = 'prod';
    const auth_time = Math.floor(Date.now() / 1000);
    const googleClaims = { sub: 'google-sub', email: 'person@gmail.com', 'cognito:username': 'Google_person', auth_time };
    const password = 'StrongPassword!123';
    for (const claims of [
      { ...googleClaims, token_use: 'access' },
      { ...googleClaims, auth_time: auth_time - 301 },
      { ...googleClaims, email_verified: 'false' },
      { ...googleClaims, 'cognito:username': 'native-user' },
    ]) {
      assert.ok([401,403].includes((await invoke('POST', '/auth/add-google-password', claims, { password })).statusCode));
    }
    assert.equal((await invoke('POST', '/auth/add-google-password', googleClaims, { password: 'weak' })).statusCode, 422);
    assert.equal(passwordSetup.length, 0);
    assert.equal((await invoke('POST', '/auth/add-google-password', googleClaims, { password, sub: 'ignored' })).statusCode, 200);
    assert.deepEqual(passwordSetup.map(payload => payload.sub), ['google-sub']);
    const incomplete = await invoke('POST', '/users/me/sync', {sub:'incomplete-user',email:'incomplete@example.test',origin_jti:'incomplete-session'}, {});
    assert.equal(incomplete.statusCode, 200);
    assert.equal(JSON.parse(incomplete.body).termsAccepted, false);
    assert.equal((await invoke('GET','/sync',{sub:'incomplete-user',email:'incomplete@example.test',origin_jti:'incomplete-session'})).statusCode,403);
    assert.equal((await invoke('POST','/users/me/terms',{sub:'incomplete-user',email:'incomplete@example.test',origin_jti:'incomplete-session'},{agree:true,version:'2026-12-02'})).statusCode,200);
    const signup = await invoke('POST', '/users/me/sync', {}, { termsAccepted: true, termsVersion: '2026-12-02' });
    assert.equal(signup.statusCode, 200);
    assert.equal(JSON.parse(signup.body).created, true);
    assert.equal((await invoke('POST', '/db-test')).statusCode, 404);
    const alias = { sub: 'linked-apple', origin_jti: 'linked-apple-session',
      'cognito:username': 'SignInWithApple_linked',
      identities: JSON.stringify([{ providerName: 'SignInWithApple', userId: 'linked-apple-id' }]) };
    const linkedSignup = await invoke('POST', '/users/me/sync', alias);
    assert.equal(linkedSignup.statusCode, 200);
    assert.equal(JSON.parse(linkedSignup.body).user.id, JSON.parse(signup.body).user.id);
    assert.equal(JSON.parse(linkedSignup.body).termsAccepted, true);
    const linkedProfile = await invoke('GET', '/users/me', alias);
    assert.equal(linkedProfile.statusCode, 200);
    assert.equal(JSON.parse(linkedProfile.body).user.id, JSON.parse(signup.body).user.id);
    // A bulk reset gives many tombstones the same revision.
    const { handleCycleSync } = await import('../server/api/cycle-sync.mjs');
    await db.query(`INSERT INTO cycle_sync_accounts(user_id,revision)
      SELECT id,1 FROM users WHERE cognito_sub='api-user'`);
    await db.query(`INSERT INTO cycle_day_entries(id,user_id,entry_date,sync_revision,deleted_at)
      SELECT gen_random_uuid(),id,DATE '2025-01-01'+n,1,NOW()
      FROM users CROSS JOIN generate_series(0,250) n WHERE cognito_sub='api-user'`);
    const firstPage = JSON.parse((await handleCycleSync(adapter, 'api-user', 'GET', {since: 0})).body);
    assert.equal(firstPage.entries.length, 250);
    const lastPage = JSON.parse((await handleCycleSync(adapter, 'api-user', 'GET', {
      since: firstPage.nextCursor.revision, after: firstPage.nextCursor.date,
    })).body);
    assert.equal(lastPage.entries.length, 1);
    assert.equal(lastPage.entries[0].date, '2025-09-08');
    const { handleUnifiedSync } = await import('../server/api/unified-sync.mjs');
    assert.equal((await handleUnifiedSync(adapter, 'api-user', 'POST', null)).statusCode, 400);
    assert.equal((await handleUnifiedSync(adapter, 'api-user', 'GET', {generation: 'invalid'})).statusCode, 400);
    assert.equal((await handleUnifiedSync(adapter, 'api-user', 'POST', {
      id: 'invalid-child-batch', version: 1, action: 'batch', operations: [null],
    })).statusCode, 400);
    assert.equal((await handleCycleSync(adapter, 'api-user', 'POST', {
      mutationId: '4f161303-2719-4810-8842-b6d14a6f016e', generation: 0, baseRevision: 1,
      entry: {date: '2025-02-30'},
    })).statusCode, 400);

    const status = await invoke('GET', '/billing/status');
    assert.equal(status.statusCode, 200);
    assert.equal(JSON.parse(status.body).accessKind, 'free');
    const later = await invoke('POST', '/billing/choose-later');
    assert.equal(later.statusCode, 200);
    assert.equal(JSON.parse(later.body).planPromptSeen, true);
    await db.query(
      "UPDATE free_access_windows SET started_at=NOW()-INTERVAL '73 hours',expires_at=NOW()-INTERVAL '1 hour'",
    );
    assert.equal(
      (
        await invoke(
          'POST',
          '/billing/choose-later',
          {},
          { active: true, expiresAt: '2099-01-01' },
        )
      ).statusCode,
      402,
    );
    assert.equal(
      (await invoke('GET', '/cycle/profile', {}, { active: true })).statusCode,
      402,
    );
    assert.equal(
      JSON.parse(
        (
          await invoke('GET', '/billing/status', {
            sub: 'unverified',
            email: 'unverified@example.test',
            email_verified: 'false',
          })
        ).body,
      ).active,
      undefined,
    );
    assert.equal((await invoke('POST', '/auth/sign-out')).statusCode, 200);
    assert.equal((await invoke('GET', '/billing/status')).statusCode, 401);
    assert.equal(
      (await invoke('GET', '/billing/status', { origin_jti: 'new-session' }))
        .statusCode,
      200,
    );
    assert.equal((await invoke('GET', '/billing/status', { token_use: 'access' })).statusCode, 401);
    assert.equal((await invoke('DELETE', '/users/me', { origin_jti: 'new-session', auth_time: 1 })).statusCode, 403);
    await db.query("INSERT INTO auth_session_revocations(token_family,expires_at) VALUES('expired',NOW()-INTERVAL '1 day')");
    assert.equal((await context.invoke({ internalOperation: 'support-maintenance' })).statusCode, 200);
    assert.deepEqual((await db.query('SELECT token_family FROM auth_session_revocations')).rows, [
      { token_family: 'session-one' },
    ]);
    await db.query("INSERT INTO auth_password_reset_cutoffs VALUES('api-user', 'infinity')");
    assert.equal((await invoke('GET', '/billing/status', {
      origin_jti: 'pending-reset-session', auth_time: Math.floor(Date.now() / 1000),
    })).statusCode, 401);
    await db.query("UPDATE auth_password_reset_cutoffs SET reset_at=TO_TIMESTAMP(2000) WHERE cognito_sub='api-user'");
    for (const auth_time of [undefined, 'invalid', 1999, 2000]) {
      const refreshed = { origin_jti: 'new-session', auth_time, iat: 3000 };
      assert.equal((await invoke('GET', '/billing/status', refreshed)).statusCode, 401);
    }
    assert.equal((await invoke('GET', '/billing/status', {
      origin_jti: 'fresh-login', auth_time: 2001,
    })).statusCode, 200);
    await deletion.requestDeletion(adapter, 'api-user');
    await deletion.finishDeletion(adapter, 'api-user', async () => {});
    const otherSession = {origin_jti: 'previously-issued-session'};
    assert.equal((await invoke('POST', '/users/me/sync', otherSession)).statusCode, 403);
    assert.equal((await invoke('GET', '/billing/status', otherSession)).statusCode, 403);
    assert.equal((await invoke('GET', '/billing/status', { ...otherSession, token_use: 'access' })).statusCode, 401);
    assert.equal((await db.query("SELECT id FROM users WHERE cognito_sub='api-user'")).rows.length, 0);
  } finally {
    await db.close();
  }
});
