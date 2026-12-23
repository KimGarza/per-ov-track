const { test } = require('node:test');
const assert = require('node:assert/strict');

test('preview mutations require a tester group or a fresh local proof for this session and body', async () => {
  const { allowsDevPreviewWrite, signDevPreview } = await import('../server/api/dev-preview-proof.mjs');
  const now = Date.now();
  const body = '{"plan":"monthly"}';
  const authorization = 'Bearer test-session';
  const secret = 'fixture-key';
  const proof = signDevPreview(secret, authorization, body, now);
  const event = { body, headers: { authorization, 'x-crimson-dev-preview': proof } };
  assert.equal(allowsDevPreviewWrite(event, undefined, secret, now), true);
  assert.equal(allowsDevPreviewWrite(event, undefined, undefined, now), false);
  assert.equal(allowsDevPreviewWrite(event, undefined, secret, now + 30_001), false);
  assert.equal(allowsDevPreviewWrite({ ...event, body: '{"plan":"annual"}' }, undefined, secret, now), false);
  assert.equal(allowsDevPreviewWrite({ ...event, headers: { ...event.headers, authorization: 'Bearer another-session' } }, undefined, secret, now), false);
  assert.equal(allowsDevPreviewWrite({}, ['crimson-dev-billing-testers'], undefined, now), true);
  assert.equal(allowsDevPreviewWrite({}, ['ordinary-user'], undefined, now), false);
});
