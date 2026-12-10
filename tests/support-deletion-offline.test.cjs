const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, verify, createPublicKey } = require('node:crypto');
async function fixture() {
  const db = new PGlite();
  for (const name of fs
    .readdirSync(path.join(__dirname, '../server/api/migrations'))
    .filter((n) => n.endsWith('.sql'))
    .sort())
    await db.exec(
      fs.readFileSync(
        path.join(__dirname, '../server/api/migrations', name),
        'utf8',
      ),
    );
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
test('deletion from an attached identity removes the whole app account and preserves trial history', async () => {
  const { db, adapter } = await fixture();
  try {
    const { requestDeletion, finishDeletion, hasDeletionRecord } =
      await import('../server/api/account-deletion.mjs');
    const { rows: [user] } = await db.query("SELECT id FROM users WHERE cognito_sub='one'");
    await db.query("INSERT INTO users(id,cognito_sub,email,billing_id) VALUES($1,'other','other@example.test','other')", [randomUUID()]);
    await db.query(`INSERT INTO user_identities(provider,provider_subject,user_id) VALUES
      ('cognito','linked-sub',$1),('google','google-id',$1),('apple','apple-id',$1)`, [user.id]);
    await db.query("INSERT INTO user_preferences(user_id,theme) VALUES($1,'grace')", [user.id]);
    await db.query("INSERT INTO free_access_windows(email_key) VALUES('retained-key')");
    await db.query("INSERT INTO user_free_access(user_id,email_key) VALUES($1,'retained-key')", [user.id]);
    await db.query("INSERT INTO api_smoke_tests(id,user_id) VALUES(gen_random_uuid(),'linked-sub')");
    await db.query("INSERT INTO auth_password_reset_cutoffs VALUES('linked-sub',NOW()),('other',NOW())");
    await db.query("INSERT INTO auth_password_resets(email_key,subject,expires_at) VALUES('linked-reset','linked-sub',NOW()),('other-reset','other',NOW())");

    await requestDeletion(adapter, 'linked-sub', 'Google_linked');
    assert.equal(await hasDeletionRecord(adapter, 'one'), true);
    assert.equal(await hasDeletionRecord(adapter, 'linked-sub'), true);
    const deleted = [];
    await finishDeletion(adapter, 'linked-sub', async (sub, username) => deleted.push([sub, username]));
    assert.deepEqual(deleted, [['linked-sub', 'Google_linked'], ['one', null]]);
    assert.deepEqual((await db.query('SELECT cognito_sub FROM users')).rows, [{ cognito_sub: 'other' }]);
    for (const table of ['user_identities', 'user_preferences', 'user_free_access', 'api_smoke_tests']) {
      assert.equal((await db.query(`SELECT * FROM ${table}`)).rows.length, 0, table);
    }
    assert.equal((await db.query('SELECT * FROM free_access_windows')).rows.length, 1);
    assert.deepEqual((await db.query('SELECT cognito_sub FROM auth_password_reset_cutoffs')).rows, [{ cognito_sub: 'other' }]);
    assert.deepEqual((await db.query('SELECT subject FROM auth_password_resets')).rows, [{ subject: 'other' }]);
    assert.equal((await db.query('SELECT 1 FROM account_deletions WHERE completed_at IS NOT NULL')).rows.length, 2);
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
