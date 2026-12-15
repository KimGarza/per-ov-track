const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');

test('parent approval is required before child signup and is tied to the verified child account', async () => {
  const age = await import('../server/api/age-enrollment.mjs');
  const { provisionAccount } = await import('../server/api/accounts.mjs');
  const db = new PGlite();
  try {
    const migrations = join(__dirname, '../server/api/migrations');
    for (const filename of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort())
      await db.exec(readFileSync(join(migrations, filename), 'utf8'));

    const secret = 'fixture-only-secret-that-is-at-least-32-characters';
    const messages = [];
    const sendParentMail = async message => messages.push(message);
    const action = input => age.enrollmentAction({ db, secret, input, ip: '192.0.2.1', sendParentMail });
    const parentEmail = 'parent@example.test';
    const childEmail = 'child@example.test';
    const enrollment = { action: 'authorize', method: 'native', ageBand: 'under13' };
    assert.equal((await action(enrollment)).status, 403);
    assert.equal((await action({ action: 'request-parent', parentEmail })).status, 202);
    const { reference } = messages[0];
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM users')).rows[0].count, 0);

    const approval = { reference, parentEmail, accountEmail: childEmail, noticeVersion: age.parentNoticeVersion };
    assert.equal((await age.approveParent({ db, secret, input: approval, sendParentMail })).status, 400);
    const approved = await age.approveParent({
      db, secret, input: { ...approval, signedFormReviewed: true }, sendParentMail,
    });
    assert.equal(approved.status, 200);
    const { approvalCode } = messages[1];
    const adultTicket = await action({ action: 'authorize', method: 'native', ageBand: '18plus', email: childEmail });
    assert.equal(await age.startNativeEnrollment(db, secret, { ticket: adultTicket.body.ticket, email: childEmail }), false);
    const { body: { ticket } } = await action({ ...enrollment, parentCode: approvalCode });
    assert.equal(await age.startNativeEnrollment(db, secret, { ticket, email: 'different@example.test' }), false);
    assert.equal(await age.startNativeEnrollment(db, secret, { ticket, email: childEmail }), true);

    async function provision(sub, email, method, ageTicket) {
      return db.transaction(client => provisionAccount(client, { sub, email, email_verified: true }, {
        authorizeEnrollment: user => age.enrollmentForAccount(client, secret, {
          ticket: ageTicket, accountEmail: email, method, user,
        }),
        saveEnrollment: (id, grant) => age.recordEnrollment(client, id, grant),
      }));
    }

    const native = await provision('child-sub', childEmail, 'native');
    assert.equal(native.created, true);
    const retry = await provision('child-sub', childEmail, 'native', ticket);
    assert.equal(retry.created, false);
    assert.equal((await db.query('SELECT age_band FROM users')).rows[0].age_band, 'under13');

    const federated = await action({ ...enrollment, method: 'federated', parentCode: approvalCode });
    await assert.rejects(provision('wrong-sub', 'other@example.test', 'federated', federated.body.ticket), {
      code: 'AGE_ENROLLMENT_REQUIRED',
    });
    assert.equal((await provision('child-sub', childEmail, 'federated', federated.body.ticket)).created, false);
    assert.equal(await age.parentAccount(db, secret, { parentEmail, reference, parentVerified: true }), 'child-sub');
    assert.equal(await age.parentAccount(db, secret, { parentEmail: 'wrong@example.test', reference, parentVerified: true }), null);
  } finally {
    await db.close();
  }
});
