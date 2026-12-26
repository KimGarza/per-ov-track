const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const { readFileSync } = require('node:fs');

test('recovery limits requests and requires a verified, single-use grant before changing a password', async () => {
  const { handlePasswordRecovery, cleanPasswordRecovery } = await import('../server/api/password-recovery.mjs');
  const db = new PGlite();
  try {
    const directory = 'server/api/migrations';
    for (const file of require('node:fs').readdirSync(directory).filter(name => /^\d{3}_.*\.sql$/.test(name)).sort())
      await db.exec(readFileSync(`${directory}/${file}`, 'utf8'));
    const query = db.query.bind(db);
    const emails = [];
    const updates = [];
    let ambiguous = true;
    let providerCalls = 0;
    let rejected = false;
    let deliveryFailure = false;
    let allowsEnrollment = true;
    const address = 'test@example.test';
    const account = { username: 'native-user', sub: 'native-sub' };
    const validPassword = 'NewPassword!12';
    const request = (action, body, signedIn = false) => handlePasswordRecovery({
      action, body, ip: '198.51.100.1', secret: 'recovery-only-test-secret-length-over-32',
      account: signedIn ? { id: account.sub, lookup: async () => ({ ...account, email: address }) } : undefined,
      db: { query, connect: async () => ({ query, release() {} }) },
      lookup: async (email, purpose) => email === address && (purpose === 'reset' || allowsEnrollment) ? account : null,
      send: async (email) => {
        if (deliveryFailure) throw new Error('SES rejected recovery email');
        emails.push(email);
      },
      setPassword: async (...args) => {
        providerCalls++;
        if (rejected) return { invalidPassword: true };
        if (ambiguous) throw new Error('Cognito response timed out');
        updates.push(args);
        return { updated: true };
      },
    });

    const unknown = await request('start', { email: 'unknown@example.test' });
    assert.deepEqual(unknown, { status: 200, body: { requested: true } });
    assert.equal(emails.length, 0);
    allowsEnrollment = false;
    assert.deepEqual(await request('start', { email: address, purpose: 'signup' }), { status: 200, body: { requested: false } });
    assert.deepEqual(await request('start', { email: '  TEST@EXAMPLE.TEST ' }), { status: 200, body: { requested: true } });
    const cooldown = await request('start', { email: address });
    assert.deepEqual(cooldown, unknown);
    assert.equal(emails.length, 1);

    const code = emails[0].code;
    const wrong = code === '00000000' ? '11111111' : '00000000';
    for (let attempt = 0; attempt < 5; attempt++)
      assert.equal((await request('verify', { email: address, code: wrong })).status, 400);
    assert.equal((await request('verify', { email: address, code })).status, 400);

    await query("UPDATE auth_recovery_limits SET expires_at=NOW()-INTERVAL '1 second'");
    await request('start', { email: address });
    assert.equal(emails.length, 2);
    const verify = await request('verify', { email: address, code: emails[1].code });
    assert.equal(verify.status, 200);
    const { grant } = verify.body;
    assert.deepEqual(await request('start', { email: address }), unknown);
    const inProgress = await request('start', {}, true);
    assert.equal(inProgress.status, 200);
    assert.equal(inProgress.body.requested, false);
    assert.ok(inProgress.body.retryAfterSeconds > 0 && inProgress.body.retryAfterSeconds <= 600);
    assert.equal(emails.length, 2);
    assert.equal((await request('verify', { email: address, code: emails[1].code })).status, 400);
    assert.equal((await request('complete', { email: address, grant, password: 'weak' })).status, 422);
    assert.equal((await request('complete', { email: 'other@example.test', grant, password: validPassword })).status, 400);
    assert.equal(updates.length, 0);
    assert.equal((await query('SELECT * FROM auth_password_reset_cutoffs')).rows.length, 0);
    rejected = true;
    assert.equal((await request('complete', { grant, password: validPassword }, true)).status, 422);
    assert.equal((await query('SELECT * FROM auth_password_reset_cutoffs')).rows.length, 0,
      'Cognito rejection should leave existing sessions usable');
    rejected = false;
    assert.equal((await request('complete', { email: address, grant, password: validPassword })).status, 409);
    const pending = await query(`SELECT isfinite(reset_at) AND reset_at > NOW()
      AND reset_at <= NOW()+INTERVAL '1 minute' AS bounded FROM auth_password_reset_cutoffs`);
    assert.equal(pending.rows[0].bounded, true);
    ambiguous = false;
    assert.equal((await request('complete', { email: address, grant, password: validPassword })).status, 409);
    assert.equal(providerCalls, 2, 'a retry never calls Cognito twice after an uncertain result');
    await query("UPDATE auth_password_resets SET completion_started_at=NOW()-INTERVAL '2 minutes'");
    await query("UPDATE auth_recovery_limits SET expires_at=NOW()-INTERVAL '1 second' WHERE expires_at < NOW()+INTERVAL '61 seconds'");
    assert.equal((await request('start', {}, true)).body.requested, true);
    const fresh = await request('verify', { email: address, code: emails.at(-1).code });
    assert.equal((await request('complete', { email: address, grant: fresh.body.grant, password: validPassword })).status, 200);
    const cutoff = await query('SELECT cognito_sub FROM auth_password_reset_cutoffs');
    assert.deepEqual(cutoff.rows, [{ cognito_sub: account.sub }]);
    assert.deepEqual(updates, [['native-user', 'native-sub', address, validPassword, 'reset']]);
    assert.equal((await request('complete', { email: address, grant, password: validPassword })).status, 400);
    const immediateChange = await request('start', {}, true);
    assert.equal(immediateChange.status, 429);
    assert.ok(immediateChange.body.retryAfterSeconds > 0 && immediateChange.body.retryAfterSeconds <= 60);
    await query("UPDATE auth_recovery_limits SET expires_at=NOW()-INTERVAL '1 second' WHERE expires_at < NOW()+INTERVAL '61 seconds'");
    assert.deepEqual(await request('start', {}, true), { status: 200, body: { requested: true } });
    assert.equal(emails.length, 4);

    await query("UPDATE auth_password_resets SET expires_at=NOW()-INTERVAL '1 second'");
    await cleanPasswordRecovery({ query });
    assert.equal((await query('SELECT * FROM auth_password_resets')).rows.length, 0);
    await query("UPDATE auth_recovery_limits SET expires_at=NOW()-INTERVAL '1 second'");
    deliveryFailure = true;
    assert.deepEqual(await request('start', { email: address }), unknown);
    assert.equal((await query('SELECT * FROM auth_password_resets')).rows.length, 0);
    deliveryFailure = false;
    allowsEnrollment = true;
    assert.equal((await request('start', { email: address, purpose: 'signup' })).status, 200);
    const signupCode = emails.at(-1).code;
    assert.equal((await request('verify', { email: address, code: signupCode })).status, 400);
    const signup = await request('verify', { email: address, code: signupCode, purpose: 'signup' });
    assert.equal(signup.status, 200);
    assert.equal((await request('complete', { email: address, grant: signup.body.grant, password: validPassword })).status, 400);
    assert.equal((await request('complete', { email: address, grant: signup.body.grant, password: validPassword, purpose: 'signup' })).status, 200);
    assert.deepEqual(updates.at(-1), ['native-user', 'native-sub', address, validPassword, 'signup']);

  } finally {
    await db.close();
  }
});
