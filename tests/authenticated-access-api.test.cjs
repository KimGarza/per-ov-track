const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
test('actual API enforces choose-later deadline, ignores client access flags, and rejects signed-out token families', async () => {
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
    const context = {
      ...accounts,
      ...access,
      ...offline,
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
      source + '\nrawPool=async()=>fixtureDb;globalThis.invoke=handler;',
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
                ...claims,
              },
            },
          },
        },
      });
    const incomplete = await invoke('POST', '/users/me/sync', {sub:'incomplete-user',email:'incomplete@example.test',origin_jti:'incomplete-session'}, {});
    assert.equal(incomplete.statusCode, 200);
    assert.equal(JSON.parse(incomplete.body).termsAccepted, false);
    assert.equal((await invoke('GET','/sync',{sub:'incomplete-user',email:'incomplete@example.test',origin_jti:'incomplete-session'})).statusCode,403);
    assert.equal((await invoke('POST','/users/me/terms',{sub:'incomplete-user',email:'incomplete@example.test',origin_jti:'incomplete-session'},{agree:true,version:'2026-12-02'})).statusCode,200);
    const signup = await invoke('POST', '/users/me/sync', {}, { termsAccepted: true, termsVersion: '2026-12-02' });
    assert.equal(signup.statusCode, 200);
    assert.equal(JSON.parse(signup.body).created, true);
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
  } finally {
    await db.close();
  }
});
