const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
function fixture({ failAccount = false, cancel = false, prompt, exchangeError, port = 8081 } = {}) {
  const requests = [],
    saved = [],
    initialized = [],
    exchanges = [],
    navigated = [],
    notices = [];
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
      if (prompt) return prompt();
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
      process: { env: {} },
      window: { location: {
        hostname: 'localhost', origin: `http://localhost:${port}`,
        assign: url => navigated.push(url),
        replace: url => navigated.push(url),
      } },
      require: (name) => {
        if (name === 'expo-crypto') return { randomUUID: () => 'new-login' };
        if (name.endsWith('/journalCrypto')) return { forgetJournalKey: async () => {} };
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
              if (exchangeError) throw exchangeError;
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
            authConfig: () => ({ clientId: 'crimson-client', discovery: {}, logoutEndpoint: 'https://example.test/logout' }),
            redirectUri: 'http://localhost:8081/auth/callback',
            toSession: () => session,
            saveSession: async (value) => saved.push(value),
            decodeProfile: () => ({ sub: 'user' }),
            revokeSession: async () => {},
            invalidateSessions() {},
            setSignedOutNotice: notice => notices.push(notice),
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
    navigated,
    notices,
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
  assert.equal(app.exchanges[0].redirectUri, app.requests[0].options.redirectUri);
  assert.deepEqual(app.initialized, ['id-token']);
  assert.equal(app.saved.length, 1);
  assert.equal(app.saved[0].journalLogin, 'new-login');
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

test('Google rejects an OAuth error and ignores a callback without a code', async () => {
  const rejected = fixture({ prompt: async () => ({ type: 'error', error: { code: 'state_mismatch' } }) });
  await assert.rejects(rejected.context.signIn('Google'), { code: 'ProviderAuthorizationFailed' });
  const missingCode = fixture({ prompt: async () => ({ type: 'success', params: {} }) });
  await missingCode.context.signIn('Google');
  for (const app of [rejected, missingCode]) {
    assert.deepEqual(app.exchanges, []);
    assert.deepEqual(app.initialized, []);
    assert.deepEqual(app.saved, []);
  }
});
test('a failed Google token exchange never initializes or saves a session', async () => {
  const app = fixture({ exchangeError: Error('exchange failed') });
  await assert.rejects(app.context.signIn('Google'), /exchange failed/);
  assert.equal(app.exchanges.length, 1);
  assert.deepEqual(app.initialized, []);
  assert.deepEqual(app.saved, []);
});
test('a Google callback arriving after sign-out cannot save a session', async () => {
  let finishPrompt;
  const app = fixture({ prompt: () => new Promise(resolve => { finishPrompt = resolve; }) });
  const signingIn = app.context.signIn('Google');
  await Promise.resolve();
  await app.context.signOut();
  finishPrompt({ type: 'success', params: { code: 'authorization-code' } });
  await signingIn;
  assert.deepEqual(app.initialized, []);
  assert.deepEqual(app.saved, [null]);
});

test('local logout returns through Cognito on the allowed origin and falls back to Welcome on another port', async () => {
  const supported = fixture();
  await supported.context.signOut();
  const hosted = new URL(supported.navigated[0]);
  assert.equal(hosted.pathname, '/logout');
  assert.equal(hosted.searchParams.get('logout_uri'), 'http://localhost:8081/welcome');
  assert.deepEqual(supported.saved, [null]);

  const alternate = fixture({ port: 8082 });
  await alternate.context.signOut();
  assert.deepEqual(alternate.navigated, ['/welcome']);
  assert.deepEqual(alternate.saved, [null]);
  assert.match(alternate.notices[0], /hosted sign-in session may still be active/);
});
