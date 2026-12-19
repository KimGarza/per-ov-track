const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, verify, createPublicKey } = require('node:crypto');
async function fixture(database) {
  const db = new PGlite();
  for (const name of fs
    .readdirSync(path.join(__dirname, '../server/api/migrations'))
    .filter((n) => n.endsWith('.sql'))
    .sort()) {
    const sql = fs.readFileSync(path.join(__dirname, '../server/api/migrations', name), 'utf8');
    await db.exec(database ? sql.replaceAll('current_database()', `'${database}'`) : sql);
  }
  const adapter = {
    query: db.query.bind(db),
    connect: async () => ({ query: db.query.bind(db), release() {} }),
  };
  await db.query(
    "INSERT INTO users(id,cognito_sub,email,billing_id) VALUES($1,'one','one@example.test','one')",
    [randomUUID()],
  );
  return { db, adapter };
}
test('support retries retain one request and deletion saga resumes after external failure', async () => {
  const { db, adapter } = await fixture();
  try {
    const { receiveSupport, deliverSupport } =
      await import('../server/api/support.mjs');
    const input = {
      operationId: randomUUID(),
      category: 'Feedback',
      message: 'Hello',
    };
    const a = await receiveSupport(adapter, 'one', input),
      b = await receiveSupport(adapter, 'one', input);
    assert.equal(a.status, 202);
    assert.equal(a.body.reference, b.body.reference);
    assert.equal(
      (await receiveSupport(adapter, 'one', { ...input, message: 'Different' }))
        .status,
      409,
    );
    await deliverSupport(adapter, async () => {
      throw Error('network');
    });
    assert.equal(
      (await db.query('SELECT status FROM support_messages')).rows[0].status,
      'pending',
    );
    await db.query(
      "UPDATE support_messages SET retry_after=NOW()-INTERVAL '1 minute'",
    );
    await deliverSupport(adapter, async () => {});
    assert.equal(
      (await db.query('SELECT status FROM support_messages')).rows[0].status,
      'sent',
    );
    const { requestDeletion, finishDeletion, claimPendingDeletion } =
      await import('../server/api/account-deletion.mjs');
    await requestDeletion(adapter, 'one');
    assert.equal(await claimPendingDeletion(adapter), 'one');
    assert.equal(await claimPendingDeletion(adapter), undefined);
    await assert.rejects(
      finishDeletion(adapter, 'one', async () => {
        throw Error('unavailable');
      }),
    );
    assert.equal(
      (await db.query('SELECT account_status FROM users')).rows[0]
        .account_status,
      'disabled',
    );
    assert.equal(
      (await db.query('SELECT * FROM account_deletions')).rows.length,
      1,
    );
    await requestDeletion(adapter, 'later-account');
    assert.equal(await claimPendingDeletion(adapter), 'later-account');
    await finishDeletion(adapter, 'later-account', async () => {});
    await finishDeletion(adapter, 'one', async () => {});
    assert.equal((await db.query('SELECT * FROM users')).rows.length, 0);
    assert.equal(
      (await db.query('SELECT * FROM support_messages')).rows.length,
      0,
    );
  } finally {
    await db.close();
  }
});
test('offline authorization is signed, device-bound, and capped by both 24 hours and original access expiry', async () => {
  const { issueOfflineAccess } =
    await import('../server/api/offline-access.mjs');
  const now = Date.now();
  const access = {
    active: true,
    planPromptSeen: true,
    serverNow: new Date(now).toISOString(),
    expiresAt: new Date(now + 3600000).toISOString(),
  };
  const { offline } = issueOfflineAccess(
    access,
    'one',
    'device-1234567890123456',
    'a'.repeat(64),
  );
  const p = JSON.parse(offline.payload);
  assert.equal(p.expires, now + 3600000);
  assert.equal(p.device, 'device-1234567890123456');
  const pub = createPublicKey({
    key: Buffer.concat([
      Buffer.from('302a300506032b6570032100', 'hex'),
      Buffer.from(offline.publicKey, 'hex'),
    ]),
    format: 'der',
    type: 'spki',
  });
  assert.equal(
    verify(
      null,
      Buffer.from(offline.payload),
      pub,
      Buffer.from(offline.signature, 'hex'),
    ),
    true,
  );
  assert.equal(
    verify(
      null,
      Buffer.from(offline.payload + ' '),
      pub,
      Buffer.from(offline.signature, 'hex'),
    ),
    false,
  );
  assert.equal(
    JSON.parse(
      issueOfflineAccess(
        { ...access, expiresAt: new Date(now + 10 * 86400000).toISOString() },
        'one',
        'device-1234567890123456',
        'a'.repeat(64),
      ).offline.payload,
    ).expires,
    now + 86400000,
  );
  assert.deepEqual(
    issueOfflineAccess(
      { ...access, active: false },
      'one',
      'device-1234567890123456',
      'a'.repeat(64),
    ),
    {},
  );
});

test('the restricted runtime records Terms acceptance and cannot publish a version', async () => {
  const { db, adapter } = await fixture();
  try {
    const { acceptTermsVersion, currentTerms, termsStatus } = await import('../server/api/terms.mjs');
    await db.exec('SET ROLE crimson_api_runtime');
    const terms = await currentTerms(adapter);
    assert.equal(await acceptTermsVersion(adapter, 'one', 'stale'), false);
    assert.equal(await acceptTermsVersion(adapter, 'one', terms.version), true);
    assert.equal((await termsStatus(adapter, 'one')).termsAccepted, true);
    await assert.rejects(db.query('UPDATE terms_publication SET version=version'), error => error.code === '42501');
  } finally {
    await db.close();
  }
});

test('deletion email codes verify once and confirmation is bound to the original session', async () => {
  const { db, adapter } = await fixture();
  try {
    const { consumeDeletionGrant, verifyDeletionEmail } = await import('../server/api/account-deletion-verification.mjs');
    const { requestDeletion } = await import('../server/api/account-deletion.mjs');
    const { rows: [{ id }] } = await db.query("SELECT id FROM users WHERE cognito_sub='one'");
    await db.exec('SET ROLE crimson_api_runtime');
    const secret = 'local-test-verification-key';
    const session = ['one', 'original-session'];
    let delivered;
    const args = {
      db: adapter, secret, session, userId: id,
      resolveEmail: async () => 'one@example.test',
      send: async ({ code }) => { delivered = code; },
    };
    await assert.rejects(verifyDeletionEmail({
      ...args, action: 'start', send: async () => { throw new Error('Delivery failed'); },
    }), /Delivery failed/);
    assert.equal((await verifyDeletionEmail({ ...args, action: 'start' })).status, 200);
    assert.equal((await verifyDeletionEmail({ ...args, action: 'start' })).status, 429);
    assert.equal((await verifyDeletionEmail({ ...args, action: 'verify', code: delivered, session: ['one', 'new-session'] })).status, 400);
    const verified = await verifyDeletionEmail({ ...args, action: 'verify', code: delivered });
    assert.equal(verified.status, 200);
    assert.equal((await verifyDeletionEmail({ ...args, action: 'verify', code: delivered })).status, 400);
    const { grant } = verified.body;
    const attempt = (session, grant) => requestDeletion(adapter, 'one', null, {
      authorize: (client, accountSubject) => consumeDeletionGrant(client, { secret, session, grant, accountSubject }),
    });
    assert.equal(await attempt(['one', 'new-session'], grant), false);
    assert.equal(await attempt(session, 'wrong-grant'), false);
    await db.query("UPDATE account_deletion_verification SET expires_at=NOW()-INTERVAL '1 minute'");
    assert.equal(await attempt(session, grant), false);
    await db.query("UPDATE account_deletion_verification SET expires_at=NOW()+INTERVAL '1 minute'");
    assert.equal((await db.query("SELECT account_status FROM users WHERE cognito_sub='one'")).rows[0].account_status, 'active');
    assert.equal(await attempt(session, grant), true);
    assert.equal((await db.query("SELECT account_status FROM users WHERE cognito_sub='one'")).rows[0].account_status, 'disabled');
    assert.equal((await db.query('SELECT * FROM account_deletion_verification')).rowCount, 0);
  } finally {
    await db.close();
  }
});


test('all environments publish the canonical Terms and preserve archived acceptance', async () => {
  for (const environment of ['dev', 'stage', 'prod']) {
    const { db, adapter } = await fixture(`crimrhyth_${environment}`);
    try {
      const { acceptTermsVersion, currentTerms, termsStatus } = await import('../server/api/terms.mjs');
      const target = '2026-12-17';
      assert.equal((await currentTerms(adapter)).version, target);
      if (environment === 'dev') {
        await db.query("UPDATE terms_publication SET version='2026-12-18-dev-1' WHERE singleton");
        assert.equal(await acceptTermsVersion(adapter, 'one', '2026-12-18-dev-1'), true);
        await db.query("UPDATE terms_publication SET version='2026-12-17' WHERE singleton");
        assert.deepEqual(await termsStatus(adapter, 'one'), { termsAccepted: false, termsUpdateRequired: true });
        assert.equal(await acceptTermsVersion(adapter, 'one', '2026-12-18-dev-1'), false);
      }
      assert.equal(await acceptTermsVersion(adapter, 'one', target), true);
      assert.deepEqual(await termsStatus(adapter, 'one'), { termsAccepted: true, termsUpdateRequired: false });
      assert.equal((await db.query('SELECT * FROM terms_acceptances')).rows.length, environment === 'dev' ? 2 : 1);
    } finally { await db.close(); }
  }
});

test('profile skip, ticket acknowledgement and verified purchase enqueue one email per event', async () => {
  const { db, adapter } = await fixture();
  try {
    const { savePreferredName } = await import('../server/api/account-profile.mjs');
    const { receiveSupport } = await import('../server/api/support.mjs');
    const { deliverAccountNotifications } = await import('../server/api/account-notifications.mjs');
    await db.query("UPDATE users SET email_verified=true, name_prompt_pending=true WHERE cognito_sub='one'");
    assert.equal((await savePreferredName(adapter, 'one', { name: '' })).body.preferredName, null);
    assert.equal((await savePreferredName(adapter, 'one', { name: 'Maya' })).body.preferredName, 'Maya');
    const input = { category: 'Feedback', message: 'Example', operationId: randomUUID(), name: 'May' };
    await receiveSupport(adapter, 'one', input);
    await receiveSupport(adapter, 'one', input);
    await db.query(`UPDATE subscription_access SET active=true, expires_at=NOW()+INTERVAL '1 day',
      verified_until=NOW()+INTERVAL '5 minutes', is_sandbox=false, product_id='crimson_monthly',
      access_kind='subscription', billing_store='play_store'
      WHERE user_id=(SELECT id FROM users WHERE cognito_sub='one')`);
    await db.query('UPDATE subscription_access SET active=true');
    const emails = [];
    await deliverAccountNotifications(adapter, async email => { emails.push(email); });
    await deliverAccountNotifications(adapter, async email => { emails.push(email); });
    assert.equal(emails.length, 3);
    assert.match(emails.find(email => email.subject.startsWith('Welcome')).body, /^Thanks for joining/);
    assert.match(emails.find(email => email.subject.startsWith('We received')).body, /^Hi May,/);
    assert.match(emails.find(email => email.subject.startsWith('Thanks for subscribing')).body, /Hi Maya,[\s\S]+play\.google\.com/);
  } finally { await db.close(); }
});

test('repeat lifecycle events trigger a review flag and a cleared flag starts a new review window', async () => {
  const { db, adapter } = await fixture();
  try {
    const { flagRepeatedSignup, rejectFlaggedSignup } = await import('../server/api/signup-flags.mjs');
    const key = 'test-protected-email-key';
    for (const [event, days] of [['created', 6], ['deleted', 5], ['created', 4], ['deleted', 3], ['created', 2], ['deleted', 1]]) {
      await db.query("INSERT INTO account_lifecycle_history VALUES($1,$2,$3,NOW()-$4::int*INTERVAL '1 day')", [randomUUID(), event, key, days]);
    }
    await flagRepeatedSignup(adapter, key);
    await rejectFlaggedSignup(adapter, key);
    await db.query("INSERT INTO account_lifecycle_history VALUES($1,'created',$2,NOW())", [randomUUID(), key]);
    await flagRepeatedSignup(adapter, key);
    await assert.rejects(rejectFlaggedSignup(adapter, key), { code: 'SIGNUP_REVIEW_REQUIRED' });
    await db.query('UPDATE account_signup_flags SET cleared_at=NOW() WHERE email_key=$1', [key]);
    await flagRepeatedSignup(adapter, key);
    await rejectFlaggedSignup(adapter, key);
  } finally { await db.close(); }
});

test('dev purchase previews keep each plan in its login session without touching billing', async () => {
  const { db, adapter } = await fixture('crimrhyth_dev');
  try {
    const { allowsSubscriptionPreview, changeSubscriptionPreview, subscriptionPreview } = await import('../server/api/dev-subscription-preview.mjs');
    assert.equal(allowsSubscriptionPreview('dev', 'crimrhyth_dev', 'session-one'), true);
    assert.equal(allowsSubscriptionPreview('prod', 'crimrhyth_prod', 'session-one'), false);
    assert.equal(allowsSubscriptionPreview('dev', 'crimrhyth_stage', 'session-one'), false);
    assert.equal(allowsSubscriptionPreview('dev', 'crimrhyth_dev', null), false);
    assert.equal(await subscriptionPreview(adapter, 'one', 'session-one', 'monthly'), null);
    await db.query("UPDATE users SET email_verified=true WHERE cognito_sub='one'");
    const initialBilling = (await db.query('SELECT * FROM subscription_access')).rows;
    assert.equal((await subscriptionPreview(adapter, 'one', 'session-one', 'monthly')).previewPlan, 'monthly');
    assert.equal((await subscriptionPreview(adapter, 'one', 'session-one', 'annual')).previewPlan, 'annual');
    assert.equal((await subscriptionPreview(adapter, 'one', 'session-one')).planPromptSeen, true);
    assert.equal(await changeSubscriptionPreview(adapter, 'one', 'session-two', 'cancel'), false);
    assert.equal(await changeSubscriptionPreview(adapter, 'one', 'session-one', 'cancel'), true);
    assert.equal((await subscriptionPreview(adapter, 'one', 'session-one')).previewCanceled, true);
    assert.equal((await subscriptionPreview(adapter, 'one', 'session-one')).active, true);
    assert.equal(await changeSubscriptionPreview(adapter, 'one', 'session-one', 'end'), true);
    assert.equal(await subscriptionPreview(adapter, 'one', 'session-one'), null);
    await subscriptionPreview(adapter, 'one', 'session-one', 'annual');
    assert.equal(await subscriptionPreview(adapter, 'one', 'session-two'), null);
    await db.query("SELECT set_config('app.cognito_sub','one',false),set_config('app.billing_environment','dev',false)");
    const hasAccess = async family => {
      await db.query("SELECT set_config('app.dev_preview_session',$1,false)", [family]);
      return (await db.query("SELECT has_subscription_access(id) AS allowed FROM users WHERE cognito_sub='one'")).rows[0].allowed;
    };
    assert.equal(await hasAccess('session-one'), true);
    assert.equal(await hasAccess('session-two'), false);
    await db.query("INSERT INTO auth_session_revocations(token_family,expires_at) VALUES('session-one',NOW()+INTERVAL '30 days')");
    assert.equal(await hasAccess('session-one'), false);

    await db.query("UPDATE dev_subscription_previews SET expires_at=NOW()-INTERVAL '1 second'");
    assert.equal(await subscriptionPreview(adapter, 'one', 'session-one'), null);
    assert.deepEqual((await db.query('SELECT * FROM subscription_access')).rows, initialBilling);
    assert.equal((await db.query('SELECT * FROM account_notifications')).rows.length, 0);
  } finally { await db.close(); }
});

test('support limits new tickets to three per rolling day and lets existing submissions retry', async () => {
  const { db, adapter } = await fixture();
  try {
    const { receiveSupport } = await import('../server/api/support.mjs');
    const input = { operationId: randomUUID(), category: 'Feedback', name: 'Test', message: 'Original ticket' };
    const first = await receiveSupport(adapter, 'one', input);
    for (let i = 0; i < 2; i++) {
      const result = await receiveSupport(adapter, 'one', { ...input, operationId: randomUUID() });
      assert.equal(result.status, 202);
    }
    const extra = { ...input, operationId: randomUUID(), message: 'Fourth' };
    const limited = await receiveSupport(adapter, 'one', extra);
    assert.equal(limited.status, 429);
    assert.ok(limited.body.retryAfterSeconds > 86300);
    assert.deepEqual(await receiveSupport(adapter, 'one', input), first);
    await db.query("UPDATE support_messages SET created_at=NOW()-INTERVAL '25 hours' WHERE operation_id=$1", [input.operationId]);
    assert.equal((await receiveSupport(adapter, 'one', extra)).status, 202);
  } finally { await db.close(); }
});

test('confirmed full dev reset can clear retained trial and signup history only after every account is deleted', async () => {
  for (const environment of ['dev', 'stage', 'prod']) {
    const { db } = await fixture(`crimrhyth_${environment}`);
    try {
      await db.query("INSERT INTO free_access_windows(email_key) VALUES('reset-test')");
      await db.query("INSERT INTO user_free_access(user_id,email_key) SELECT id,'reset-test' FROM users");
      await db.query("INSERT INTO account_signup_flags(email_key) VALUES('reset-test')");
      assert.equal((await db.query('SELECT public.finish_dev_account_reset() AS reset')).rows[0].reset,false);
      assert.equal((await db.query('SELECT * FROM free_access_windows')).rows.length,1);
      await db.query('DELETE FROM users');
      assert.equal((await db.query('SELECT public.finish_dev_account_reset() AS reset')).rows[0].reset,environment==='dev');
      for (const table of ['free_access_windows','account_signup_flags','account_lifecycle_history']) {
        const {rows}=await db.query('SELECT * FROM '+table);
        assert.equal(rows.length===0,environment==='dev');
      }
    } finally { await db.close(); }
  }
});
