const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const vm = require('node:vm');

test('first Google password attaches to the existing Cognito subject and cannot overwrite a password', async () => {
  const attributes = { sub: 'original-sub', email: 'person@gmail.com', email_verified: 'true' };
  const user = {
    Enabled: true, Username: 'Google_original',
    UserStatus: 'EXTERNAL_PROVIDER',
    UserAttributes: Object.entries(attributes).map(([Name, Value]) => ({ Name, Value })),
  };
  const writes = [];
  class AdminGetUserCommand { constructor(input) { this.input = input; } }
  class AdminSetUserPasswordCommand { constructor(input) { this.input = input; } }
  class IdentityProvider {
    async send(command) {
      if (command instanceof AdminGetUserCommand) {
        assert.ok([user.Username, attributes.email].includes(command.input.Username));
        return user;
      }
      assert.ok(command instanceof AdminSetUserPasswordCommand);
      writes.push(command.input);
      user.UserStatus = 'CONFIRMED';
      return {};
    }
  }

  const source = readFileSync('server/api/external-relay.mjs', 'utf8')
    .replace(/^import[\s\S]*?;\n/gm, '').replace('export async function handler', 'async function handler');
  const handler = vm.runInNewContext(source + '\nhandler', {
    CognitoIdentityProviderClient: IdentityProvider, AdminGetUserCommand, AdminSetUserPasswordCommand,
    process: { env: { COGNITO_USER_POOL_ID: 'test-pool' } },
  });
  const request = {
    operation: 'recovery-complete', purpose: 'signup', username: user.Username, sub: attributes.sub,
    email: attributes.email, password: 'StrongPassword!123',
  };
  assert.equal((await handler({ ...request, sub: 'wrong-sub' })).updated, false);
  assert.equal((await handler({ ...request, email: 'other@gmail.com' })).updated, false);
  assert.equal((await handler({ operation: 'recovery-lookup', email: attributes.email })), null);
  assert.equal(writes.length, 0);
  const profileRequest = { operation: 'cognito-sign-in-profile', username: user.Username, sub: attributes.sub };
  assert.equal((await handler(profileRequest)).hasNativePassword, false);
  assert.equal((await handler(request)).updated, true);
  assert.equal(writes[0].Username, user.Username);
  assert.equal(writes[0].Permanent, true);
  assert.equal((await handler(request)).updated, false);
  assert.equal(writes.length, 1);
  assert.equal((await handler(profileRequest)).hasNativePassword, true);
  assert.equal((await handler({ operation: 'recovery-lookup', email: attributes.email })).sub, attributes.sub);
});
