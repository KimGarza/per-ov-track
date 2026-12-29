const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createHmac } = require('node:crypto');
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
    let hasNativePassword = false;
    const poolSubjects = new Set();
    let deferDeleteIdentity = false;
    const recoveryEmails = [];
    const deletionEmails = [];
    const context = {
      relayFixture: async (operation, { sub, username, email, code, purpose }) => {
        if (operation === 'billing') throw new Error('Fixture billing provider unavailable');
        if (operation === 'list-dev-reset-subjects') return { subjects: [...poolSubjects], next: null };
        if (operation === 'delete-identity') {
          if (deferDeleteIdentity) throw new Error('Identity provider temporarily unavailable');
          poolSubjects.delete(sub);
          return { deleted: true };
        }
        if (operation === 'recovery-lookup') {
          assert.equal(sub, 'api-user');
          assert.equal(username, 'api-native');
          return { sub, username, email: 'kim@example.test' };
        }
        if (operation === 'recovery-email') {
          (purpose === 'delete-account' ? deletionEmails : recoveryEmails).push({ email, code });
          return { sent: true };
        }
        assert.equal(operation, 'cognito-sign-in-profile');
        assert.equal(sub, 'google-first');
        assert.equal(username, 'Google_person');
        return { hasNativePassword, identities: '[{"providerName":"Google","userId":"google-provider"}]' };
      },
      ...accounts,
      ...(await import('../server/api/journal-account-key.mjs')),
      ...(await import('../server/api/dev-subscription-preview.mjs')),
      ...(await import('../server/api/notification-delivery.mjs')),
      ...(await import('../server/api/signup-flags.mjs')),
      ...(await import('../server/api/account-profile.mjs')),
      ...(await import('../server/api/account-notifications.mjs')),
      ...deletion,
      ...(await import('../server/api/account-security-routes.mjs')),
      ...(await import('../server/api/support-admin.mjs')),
      ...(await import('../server/api/account-deletion-verification.mjs')),
      ...access,
      ...offline,
      compactSync: async () => {},
      deliverSupport: async () => ({ sent: 0 }),
      ...(await import('../server/api/password-recovery.mjs')),
      ...(await import('../server/api/terms.mjs')),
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
          http: { method, sourceIp: '198.51.100.1' },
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
    const googleClaims = {
      sub: 'google-first',
      email: 'person@gmail.com',
      'cognito:username': 'Google_person',
    };
    const terms = { termsAccepted: true, termsVersion: '2026-12-02' };
    const first = await invoke('POST', '/users/me/sync', googleClaims, terms);
    assert.equal(first.statusCode, 200);
    assert.equal(JSON.parse(first.body).created, true);
    const published = await invoke('GET', '/terms/current');
    assert.equal(JSON.parse(published.body).version, '2026-12-02');
    await db.query('INSERT INTO terms_documents(version,effective_date,sections) VALUES($1,$2,$3::jsonb)',
      ['fixture-next', 'January 1, 2027', JSON.stringify([['Changes', 'The updated terms.']])]);
    await db.query("UPDATE terms_publication SET version='fixture-next'");
    const returningConsents = JSON.parse((await invoke('POST', '/users/me/sync', googleClaims)).body);
    assert.equal(returningConsents.termsAccepted, false);
    assert.equal(returningConsents.termsUpdateRequired, true);
    assert.equal((await invoke('GET', '/users/me', googleClaims)).statusCode, 200);
    assert.equal((await invoke('GET', '/users/me/password-reset', googleClaims)).statusCode, 200);
    assert.equal((await invoke('POST', '/users/me/deletion-verification/start', googleClaims)).statusCode, 200);
    assert.equal(deletionEmails.at(-1).email, googleClaims.email);
    assert.equal((await invoke('GET', '/sync', googleClaims)).statusCode, 403);
    assert.equal((await invoke('PATCH', '/users/me', googleClaims, { avatar: 'flower' })).statusCode, 403);
    assert.equal((await invoke('POST', '/users/me/terms', googleClaims, { agree: true, version: '2026-12-02' })).statusCode, 409);
    assert.equal((await invoke('POST', '/users/me/terms', googleClaims, { agree: true, version: 'fixture-next' })).statusCode, 200);
    assert.equal((await invoke('GET', '/users/me', googleClaims)).statusCode, 200);
    assert.equal((await db.query('SELECT version FROM terms_acceptances ORDER BY version')).rows.length, 2);
    await db.query("UPDATE terms_publication SET version='2026-12-02'");
    assert.equal((await invoke('POST', '/users/me/terms', googleClaims, { agree: true, version: '2026-12-02' })).statusCode, 200);
    const recoveryPath = '/users/me/password-reset';
    const socialOptions = await invoke('GET', recoveryPath, googleClaims);
    assert.equal(socialOptions.statusCode, 200);
    assert.deepEqual(JSON.parse(socialOptions.body).methods, ['google']);
    assert.equal((await invoke('POST', recoveryPath + '/start', googleClaims)).statusCode, 409);
    assert.equal(recoveryEmails.length, 0);
    hasNativePassword = true;
    const returning = await invoke('POST', '/users/me/sync', googleClaims);
    assert.equal(returning.statusCode, 200);
    assert.equal(JSON.parse(returning.body).created, false);
    const account = JSON.parse(first.body).user.id;
    assert.equal(JSON.parse(returning.body).user.id, account);
    assert.deepEqual(JSON.parse((await invoke('GET', recoveryPath, googleClaims)).body).methods,
      ['google', 'native']);
    assert.deepEqual((await db.query(
      'SELECT provider FROM account_sign_in_methods WHERE user_id=$1 ORDER BY provider', [account],
    )).rows.map(row => row.provider), ['google', 'native']);
    const incomplete = await invoke('POST', '/users/me/sync', {sub:'incomplete-user',email:'incomplete@example.test',origin_jti:'incomplete-session'}, {});
    assert.equal(incomplete.statusCode, 200);
    assert.equal(JSON.parse(incomplete.body).termsAccepted, false);
    assert.equal((await invoke('GET','/sync',{sub:'incomplete-user',email:'incomplete@example.test',origin_jti:'incomplete-session'})).statusCode,403);
    assert.equal((await invoke('POST','/users/me/terms',{sub:'incomplete-user',email:'incomplete@example.test',origin_jti:'incomplete-session'},{agree:true,version:'2026-12-02'})).statusCode,200);
    const signup = await invoke('POST', '/users/me/sync', { 'cognito:username': 'api-native' }, terms);
    assert.equal(signup.statusCode, 200);
    assert.equal(JSON.parse(signup.body).created, true);
    assert.deepEqual(JSON.parse((await invoke('GET', recoveryPath)).body).methods, ['native']);
    const ipLimitKey = createHmac('sha256', 'abcdefghijklmnopqrstuvwxyz1234567890')
      .update(JSON.stringify(['ip:start', '198.51.100.1'])).digest('hex');
    await db.query("INSERT INTO auth_recovery_limits VALUES($1,12,NOW()+INTERVAL '10 minutes')", [ipLimitKey]);
    const publicStart = await invoke('POST', '/auth/password-reset/start', {}, { email: 'kim@example.test' });
    assert.equal(publicStart.statusCode, 429);
    const signedStart = await invoke('POST', recoveryPath + '/start', {}, {
      email: 'other@example.test', purpose: 'signup',
    });
    assert.equal(signedStart.statusCode, 200);
    assert.deepEqual(JSON.parse(signedStart.body), { requested: true });
    assert.equal(recoveryEmails.length, 1);
    assert.equal(recoveryEmails[0].email, 'kim@example.test');
    const repeat = await invoke('POST', recoveryPath + '/start');
    assert.equal(repeat.statusCode, 429);
    assert.ok(JSON.parse(repeat.body).retryAfterSeconds > 0);
    const verified = await invoke('POST', recoveryPath + '/verify', {}, { code: recoveryEmails[0].code });
    assert.equal(verified.statusCode, 200);
    assert.match(JSON.parse(verified.body).grant, /^[A-Za-z0-9_-]{43}$/);
    assert.equal(recoveryEmails.length, 1);
    assert.equal((await invoke('POST', '/db-test')).statusCode, 404);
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
    const verificationCount = async () => (await db.query("SELECT last_value FROM subscription_verification_order")).rows[0].last_value;
    const freshVerification = await verificationCount();
    assert.equal((await invoke('GET', '/cycle/profile')).statusCode, 200);
    assert.equal((await invoke('GET', '/cycle/profile')).statusCode, 200);
    assert.equal(await verificationCount(), freshVerification);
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
    let attempts = 0;
    context.verifyAndSaveAccess = async (options) => {
      if (++attempts === 1) throw new access.AccessVerificationSuperseded();
      return access.verifyAndSaveAccess(options);
    };
    try {
      const expired = await invoke('GET', '/billing/status');
      assert.equal(expired.statusCode, 200);
      assert.equal(JSON.parse(expired.body).accessKind, 'none');
      assert.equal(JSON.parse(expired.body).active, false);
      assert.equal(attempts, 2);
    } finally {
      context.verifyAndSaveAccess = access.verifyAndSaveAccess;
    }
    assert.equal((await invoke('GET', '/billing/dev-trial')).statusCode, 404);
    const originalEnvironment = context.process.env;
    context.process.env = { ...originalEnvironment, APP_ENV: 'dev', DB_NAME: 'crimrhyth_dev', EXTERNAL_RELAY_NAME: 'fixture-relay' };
    try {
      const local = await invoke('GET', '/billing/dev-trial');
      assert.equal(local.statusCode, 200);
      assert.equal(JSON.parse(local.body).accessKind, 'none');
      assert.equal(JSON.parse(local.body).billingVerificationUnavailable, undefined);
      assert.equal((await invoke('POST', '/billing/dev-trial')).statusCode, 402);
      assert.equal(JSON.parse((await invoke('GET', '/billing/status')).body).billingVerificationUnavailable, true);
    } finally {
      context.process.env = originalEnvironment;
    }
    const protectedCycle = await invoke('GET', '/cycle/profile', {}, { active: true });
    assert.equal(protectedCycle.statusCode, 402);
    assert.deepEqual(JSON.parse(protectedCycle.body), { error: 'SUBSCRIPTION_REQUIRED' });

    context.verifyAndSaveAccess = async () => ({ active: false, billingVerificationUnavailable: true });
    try {
      assert.equal((await invoke('GET', '/cycle/profile')).statusCode, 503);
      assert.equal((await invoke('POST', '/billing/choose-later')).statusCode, 503);
      const unavailable = await invoke('GET', '/billing/status');
      assert.equal(unavailable.statusCode, 200);
      assert.equal(JSON.parse(unavailable.body).billingVerificationUnavailable, true);
    } finally {
      context.verifyAndSaveAccess = access.verifyAndSaveAccess;
    }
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
    await db.query(`INSERT INTO account_sign_in_methods(user_id,provider,provider_subject)
      SELECT id,'apple','linked-apple' FROM users WHERE cognito_sub='api-user'`);
    // The request uses the native identity, so a linked Apple method must be
    // discovered from the account before its sign-in methods are removed.
    context.process.env.EXTERNAL_RELAY_NAME = 'fixture-relay';
    const deleteClaims = { origin_jti: 'delete-session', auth_time: Math.floor(Date.now() / 1000) };
    assert.equal((await invoke('POST', '/users/me/deletion-verification/start', deleteClaims)).statusCode, 200);
    assert.equal(deletionEmails.at(-1).email, 'kim@example.test');
    const verification = await invoke('POST', '/users/me/deletion-verification/verify', deleteClaims, { code: deletionEmails.at(-1).code });
    assert.equal(verification.statusCode, 200);
    const grant = JSON.parse(verification.body).grant;
    assert.match(grant, /^[A-Za-z0-9_-]{43}$/);
    assert.equal((await invoke('DELETE', '/users/me', { ...deleteClaims, origin_jti: 'wrong-session' }, { grant })).statusCode, 403);
    deferDeleteIdentity = true;
    const deferredDeletion = await invoke('DELETE', '/users/me', deleteClaims, { grant });
    assert.equal(deferredDeletion.statusCode, 202);
    assert.deepEqual(JSON.parse(deferredDeletion.body), { deleted: false, pending: true, appleDisconnectRequired: true, billingCleanupQueued: true });
    assert.equal((await db.query('SELECT * FROM billing_deletion_jobs')).rows.length, 1);
    deferDeleteIdentity = false;
    const completedDeletion = await invoke('DELETE', '/users/me', {
      ...deleteClaims,
      'cognito:username': 'SignInWithApple_linked-apple',
    }, { grant });
    assert.equal(completedDeletion.statusCode, 200);
    assert.deepEqual(JSON.parse(completedDeletion.body), { deleted: true, appleDisconnectRequired: true, billingCleanupQueued: true });
    const otherSession = {origin_jti: 'previously-issued-session'};
    assert.equal((await invoke('POST', '/users/me/sync', otherSession)).statusCode, 403);
    assert.equal((await invoke('GET', '/billing/status', otherSession)).statusCode, 403);
    assert.equal((await invoke('GET', '/billing/status', { ...otherSession, token_use: 'access' })).statusCode, 401);
    assert.equal((await db.query("SELECT id FROM users WHERE cognito_sub='api-user'")).rows.length, 0);

    const reset = (event) => context.invoke({ internalOperation: 'dev-account-reset', ...event });
    assert.equal((await reset({ action: 'scan', source: 'database' })).statusCode, 403);
    Object.assign(context.process.env, {
      APP_ENV: 'dev',
      DB_NAME: 'crimrhyth_dev',
      AWS_LAMBDA_FUNCTION_NAME: 'crimrhyth-dev-api-handler',
      EXTERNAL_RELAY_NAME: 'fixture-relay',
    });
    assert.equal((await reset({ action: 'delete', sub: 'incomplete-user' })).statusCode, 400);
    const confirmation = 'DELETE ALL DEV USERS';
    assert.equal((await reset({
      action: 'delete', sub: 'incomplete-user', confirmation,
      requestContext: { http: { method: 'POST' } },
    })).statusCode, 401);

    await db.query("INSERT INTO user_identities(provider,provider_subject,user_id) VALUES('cognito','google-alias',$1)", [account]);
    for (const sub of ['google-first', 'google-alias', 'cognito-only']) poolSubjects.add(sub);
    const database = JSON.parse((await reset({ action: 'scan', source: 'database' })).body);
    assert.deepEqual(database.subjects.sort(), ['google-first', 'incomplete-user']);
    assert.ok(database.linkedSubjects.includes('google-alias'));
    for (const sub of database.subjects) {
      assert.equal((await reset({ action: 'delete', sub, confirmation })).statusCode, 200);
    }
    const remainingPool = JSON.parse((await reset({ action: 'scan', source: 'pool' })).body);
    assert.deepEqual(remainingPool.subjects, ['cognito-only']);
    assert.equal((await reset({ action: 'delete', sub: 'cognito-only', confirmation })).statusCode, 200);
    poolSubjects.add('cognito-only');
    assert.equal((await reset({ action: 'delete', sub: 'cognito-only', confirmation })).statusCode, 200);
    assert.equal(poolSubjects.size, 0);
    assert.equal((await db.query('SELECT * FROM users')).rows.length, 0);
    assert.equal((await db.query('SELECT * FROM account_sign_in_methods')).rows.length, 0);
    assert.equal((await db.query("SELECT * FROM account_deletions WHERE completed_at IS NULL")).rows.length, 0);
  } finally {
    await db.close();
  }
});
