const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
// Exercise the actual handler with AWS/database dependencies blocked: preflight must
// finish before authentication, billing checks, secret reads, or email delivery.
function handler() {
  const source = fs
    .readFileSync(path.join(__dirname, '../server/api/index.mjs'), 'utf8')
    .replace(/^import[\s\S]*?;\n/gm, '')
    .replaceAll('import.meta.url', JSON.stringify('file:///blocked/index.mjs'))
    .replace('export async function handler', 'async function handler');
  class BlockedClient {
    send() {
      throw new Error('Unexpected AWS operation');
    }
  }
  const context = {
    SecretsManagerClient: BlockedClient,
    SESv2Client: BlockedClient,
    CognitoIdentityProviderClient: BlockedClient,
  };
  vm.createContext(context);
  vm.runInContext(source + '\nglobalThis.invoke=handler;', context);
  return context.invoke;
}
test('browser preflight returns empty 204 without Cognito JWT or external work', async () => {
  const invoke = handler();
  for (const rawPath of [
    '/dev/support/messages',
    '/dev/billing/status',
    '/dev/cycle/sync',
  ]) {
    const result = await invoke({
      rawPath,
      requestContext: { http: { method: 'OPTIONS' } },
      headers: {
        origin: 'http://localhost:8081',
        'access-control-request-method': 'POST',
        'access-control-request-headers': 'authorization,content-type',
      },
    });
    assert.equal(result.statusCode, 204);
    assert.equal(result.body, '');
  }
});
test('the actual requests still require authentication', async () => {
  const invoke = handler();
  for (const [method, rawPath] of [
    ['POST', '/dev/support/messages'],
    ['GET', '/dev/billing/status'],
    ['GET', '/dev/cycle/sync'],
  ]) {
    const result = await invoke({
      rawPath,
      body: '{}',
      requestContext: { http: { method } },
    });
    assert.equal(result.statusCode, 401);
    assert.equal(JSON.parse(result.body).error, 'Authentication required');
  }
});
