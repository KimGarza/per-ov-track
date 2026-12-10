const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
function fixture({ failAccount = false, cancel = false } = {}) {
  const requests = [],
    saved = [],
    initialized = [],
    exchanges = [];
  const session = {
    idToken: 'id-token',
    accessToken: 'access-token',
    expiresAt: 9999999999,
  };
  class AuthRequest {
    constructor(options) {
      this.options = options;
      this.codeVerifier = 'verifier';
      requests.push(this);
    }
    async makeAuthUrlAsync() {}
    async promptAsync() {
      return cancel
        ? { type: 'dismiss' }
        : { type: 'success', params: { code: 'authorization-code' } };
    }
  }
  const fakeReact = {
    createContext: () => ({ Provider: 'provider' }),
    useRef: () => ({ current: 0 }),
    useState: (value) => [value, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useMemo: (fn) => fn(),
  };
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(
      fs.readFileSync(
        path.join(__dirname, '../src/providers/AuthProvider.tsx'),
        'utf8',
      ),
      {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.ReactJSX,
        },
      },
    ).outputText,
    {
      exports,
      require: (name) => {
        if (name === 'react') return fakeReact;
        if (name === 'react/jsx-runtime') return { jsx: (_, props) => props };
        if (name === 'react-native') return { Platform: { OS: 'web' } };
        if (name === 'expo-web-browser')
          return { maybeCompleteAuthSession() {} };
        if (name === 'expo-auth-session')
          return {
            AuthRequest,
            ResponseType: { Code: 'code' },
            exchangeCodeAsync: async (options) => {
              exchanges.push(options);
              return {};
            },
          };
        if (name.endsWith('/accountSession'))
          return {
            initializeAccount: async (token) => {
              initialized.push(token);
              if (failAccount)
                throw Error(
                  'Could not connect to your Crimson Rhythm account.',
                );
              return { user: { id: 'account' }, created: false };
            },
          };
        if (name.endsWith('/cognito'))
          return {
            emailSignIn: async () => session,
            AuthenticationError: class extends Error {
              constructor(code, message) { super(message); this.code = code; }
            },
          };
        if (name.endsWith('/offlineAccess'))
          return { clearOffline: async () => {} };
        if (name.endsWith('/billing'))
          return { clearBillingIdentity: async () => {} };
        if (name.endsWith('/api')) return { apiPost: async () => {} };
        if (name.endsWith('/diagnostics')) return { reportError() {} };
        if (name.endsWith('/auth'))
          return {
            authConfig: () => ({ clientId: 'crimson-client', discovery: {} }),
            redirectUri: 'http://localhost:8081/auth/callback',
            toSession: () => session,
            saveSession: async (value) => saved.push(value),
            decodeProfile: () => ({ sub: 'user' }),
            revokeSession: async () => {},
          };
        throw Error(name);
      },
    },
  );
  return {
    context: exports.AuthProvider({ children: null }).value,
    requests,
    saved,
    initialized,
    exchanges,
  };
}
test('Google signin requests account choice, exchanges PKCE code and initializes the account before saving a session', async () => {
  const app = fixture();
  assert.equal(app.requests.length, 0);
  await app.context.signIn('Google');
  assert.equal(app.requests[0].options.extraParams.identity_provider, 'Google');
  assert.equal(app.requests[0].options.extraParams.prompt, 'select_account');
  assert.equal(app.requests[0].options.usePKCE, true);
  assert.equal(app.exchanges[0].extraParams.code_verifier, 'verifier');
  assert.deepEqual(app.initialized, ['id-token']);
  assert.equal(app.saved.length, 1);
});
test('both signin methods fail safely when account service is unavailable; canceled Google signin creates no session', async () => {
  for (const method of ['google', 'email']) {
    const app = fixture({ failAccount: true });
    await assert.rejects(
      method === 'google'
        ? app.context.signIn('Google')
        : app.context.signInWithEmail('a@example.test', 'Good!123'),
      /couldn’t open your account/,
    );
    assert.equal(app.saved.length, 0);
  }
  const canceled = fixture({ cancel: true });
  await canceled.context.signIn('Google');
  assert.equal(canceled.exchanges.length, 0);
  assert.equal(canceled.saved.length, 0);
});
