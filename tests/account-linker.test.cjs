const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const YAML = require('yaml');

function setup(pages = [], linkError) {
  const source = YAML.parseDocument(readFileSync('infra/templates/cognito-base.yml', 'utf8'))
    .getIn(['Resources', 'AccountLinker', 'Properties', 'Code', 'ZipFile']);
  const calls = [];
  const exports = {};
  const attempts = [];
  class UpdateItemCommand { constructor(input) { this.input = input; } }
  class DynamoDBClient {
    async send(command) {
      attempts.push(command.input);
      if (attempts.length > 5) throw Object.assign(new Error(), { name: 'ConditionalCheckFailedException' });
    }
  }
  class ListUsersCommand { constructor(input) { this.input = input; } }
  class AdminLinkProviderForUserCommand { constructor(input) { this.input = input; } }
  class CognitoIdentityProviderClient {
    async send(command) {
      calls.push(command);
      if (command instanceof ListUsersCommand) return pages.shift() ?? {};
      if (linkError) throw linkError;
      return {};
    }
  }
  vm.runInNewContext(source, {
    exports,
    process: { env: { SIGNUP_ATTEMPTS_TABLE: 'test-attempts', SIGNUP_ATTEMPTS_KEY: 'test-key' } },
    require: (name) => {
      if (name === 'node:crypto') return require(name);
      if (name === '@aws-sdk/client-dynamodb') return { DynamoDBClient, UpdateItemCommand };
      return { CognitoIdentityProviderClient, ListUsersCommand, AdminLinkProviderForUserCommand };
    },
  });
  return { handler: exports.handler, calls, attempts };
}

const native = (email, overrides = {}) => ({
  UserStatus: 'CONFIRMED',
  Enabled: true,
  Username: 'existing-native-username',
  Attributes: [
    { Name: 'email', Value: email },
    { Name: 'email_verified', Value: 'true' },
  ],
  ...overrides,
});
const signup = (provider, email, emailVerified = 'true') => ({
  triggerSource: 'PreSignUp_ExternalProvider',
  userPoolId: 'test-pool',
  userName: provider + '_provider_subject',
  request: { userAttributes: { email, email_verified: emailVerified } },
  response: {},
});

test('first Google and Apple sign-in use the existing verified native Cognito account', async () => {
  for (const [provider, email] of [['Google', 'user@gmail.com'], ['SignInWithApple', 'user@example.test']]) {
    const { handler, calls } = setup([
      { Users: [], PaginationToken: 'page-two' },
      { Users: [native(email)] },
    ]);
    const event = signup(provider, email);
    assert.equal(await handler(event), event);
    assert.equal(calls.length, 3);
    assert.equal(calls[1].input.PaginationToken, 'page-two');
    const { UserPoolId, DestinationUser, SourceUser } = calls[2].input;
    assert.equal(UserPoolId, 'test-pool');
    assert.equal(DestinationUser.ProviderName, 'Cognito');
    assert.equal(DestinationUser.ProviderAttributeValue, 'existing-native-username');
    assert.equal(SourceUser.ProviderName, provider);
    assert.equal(SourceUser.ProviderAttributeName, 'Cognito_Subject');
    assert.equal(SourceUser.ProviderAttributeValue, 'provider_subject');
  }
});

test('native signup, unverified source, Google third-party addresses, and Apple relay are not auto-linked', async () => {
  const { handler, calls } = setup();
  for (const event of [
    { ...signup('Google', 'user@gmail.com'), triggerSource: 'PreSignUp_SignUp' },
    signup('Google', 'user@gmail.com', 'false'),
    signup('Google', 'user@example.test'),
    signup('SignInWithApple', 'user@privaterelay.appleid.com'),
  ]) assert.equal(await handler(event), event);
  assert.equal(calls.length, 0);
});

test('a new social account can sign up, while ambiguous and unverified matches fail closed', async () => {
  const email = 'user@gmail.com';
  const event = signup('Google', email);
  const fresh = setup([{ Users: [] }]);
  assert.equal(await fresh.handler(event), event);
  assert.equal(fresh.calls.length, 1);
  for (const users of [
    [native(email), native(email, { Username: 'second' })],
    [native(email, { Attributes: [{ Name: 'email', Value: email }] })],
    [native(email, { Enabled: false })],
    [native(email, { Username: 'signinwithapple_existing', UserStatus: 'EXTERNAL_PROVIDER' })],
  ]) {
    const { handler, calls } = setup([{ Users: users }]);
    await assert.rejects(handler(event), /link/i);
    assert.equal(calls.length, 1);
  }
  const failure = setup([{ Users: [native(email)] }], new Error('Link unavailable'));
  await assert.rejects(failure.handler(event), /Link unavailable/);
});

test('direct native signups are rate-limited without sending an address to the throttle table', async () => {
  const { handler, attempts, calls } = setup();
  const event = { ...signup('Google', 'user@gmail.com'), triggerSource: 'PreSignUp_SignUp' };
  for (let i = 0; i < 5; i++) assert.equal(await handler(event), event);
  await assert.rejects(handler(event), /rate limited/);
  assert.equal(calls.length, 0);
  assert.match(attempts[0].Key.emailWindow.S, /^[a-f0-9]{64}$/);
  assert.equal(attempts[0].ExpressionAttributeValues[':limit'].N, '5');
});
