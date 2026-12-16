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


test('the Terms wording exercise only publishes on dev and requires new acceptance', async () => {
  const { db, adapter } = await fixture();
  try {
    const { acceptTermsVersion, currentTerms, termsStatus } = await import('../server/api/terms.mjs');
    const previous = await currentTerms(adapter);
    assert.equal(previous.version, '2026-12-02');
    assert.equal(await acceptTermsVersion(adapter, 'one', previous.version), true);
    const migration = fs.readFileSync(path.join(__dirname, '../server/api/migrations/030_dev_terms_reacceptance.sql'), 'utf8');
    await db.exec(migration.replace('current_database()', "'crimrhyth_stage'"));
    assert.equal((await currentTerms(adapter)).version, previous.version);
    await db.exec(migration.replace('current_database()', "'crimrhyth_dev'"));
    const current = await currentTerms(adapter);
    assert.equal(current.version, '2026-12-16-dev-1');
    assert.deepEqual(await termsStatus(adapter, 'one'), { termsAccepted: false, termsUpdateRequired: true });
    assert.equal(await acceptTermsVersion(adapter, 'one', previous.version), false);
    assert.equal(await acceptTermsVersion(adapter, 'one', current.version), true);
    assert.deepEqual(await termsStatus(adapter, 'one'), { termsAccepted: true, termsUpdateRequired: false });
  } finally {
    await db.close();
  }
});
