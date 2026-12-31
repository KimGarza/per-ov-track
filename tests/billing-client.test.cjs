const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const vm = require('node:vm');
const ts = require('typescript');
function fixture(platform = 'android', key = 'public-test-key', environment = 'prod', debug = false, storeSandbox = false, licenseTest = false) {
  let configured = false, identity;
  const calls = [];
  const sdk = {
    isConfigured: async () => configured,
    configure: options => { configured = true; identity = options.appUserID; calls.push(['configure', identity]); calls.key=options.apiKey; },
    getAppUserID: async () => identity,
    logIn: async id => { identity = id; calls.push(['login', id]); },
    logOut: async () => { identity = 'anonymous'; calls.push(['logout']); },
    isAnonymous: async () => identity === 'anonymous',
    invalidateCustomerInfoCache: async () => {},
    getCustomerInfo: async () => ({ identity }),
    getOfferings: async () => ({ current: { availablePackages: [{ identifier: 'monthly' }] } }),
    purchasePackage: async item => { calls.push(['purchase', identity]); return { customerInfo: { identity }, item }; },
    restorePurchases: async () => ({ identity }),
    showManageSubscriptions: async () => { calls.push(['manage', identity]); },
  };
  const exports = {};
  const source = fs.readFileSync(require('node:path').join(__dirname, '../src/services/billing.ts'), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, {
    exports, __DEV__: debug, process: { env: { EXPO_PUBLIC_APP_ENV: environment, EXPO_PUBLIC_REVENUECAT_ANDROID_KEY: key, EXPO_PUBLIC_REVENUECAT_IOS_KEY: key, EXPO_PUBLIC_REVENUECAT_TEST_KEY: key, EXPO_PUBLIC_BILLING_STORE_SANDBOX: String(storeSandbox), EXPO_PUBLIC_BILLING_PLAY_LICENSE_TEST: String(licenseTest) } },
    require: name => name === 'react-native' ? { Platform: { OS: platform } } : name === 'expo-constants' ? { default: { executionEnvironment: 'standalone' }, ExecutionEnvironment: { StoreClient: 'storeClient' } } : { __esModule: true, default: sdk },
  });
  return { billing: exports, calls };
}
test('SDK configures once and serializes purchases, restore, switching accounts and logout', async () => {
  const { billing, calls } = fixture();
  await billing.loadBilling('user-a');
  await billing.buyPackage('user-a', { identifier: 'monthly' });
  const restored = await billing.restoreBilling('user-b');
  assert.equal(restored.identity, 'user-b');
  await billing.manageBilling('user-b');
  await billing.clearBillingIdentity();
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [['configure', 'user-a'], ['purchase', 'user-a'], ['login', 'user-b'], ['manage', 'user-b'], ['logout']]);
});
test('web and unconfigured builds never configure a native purchasing SDK', async () => {
  for (const { billing, calls } of [fixture('web'), fixture('android', '')]) {
    assert.ok(billing.billingUnavailableReason());
    await assert.rejects(billing.loadBilling('user-a'));
    assert.equal(calls.length, 0);
  }
});
test('simultaneous account operations stay ordered and reject unsigned-in purchases', async () => {
  const { billing, calls } = fixture();
  const [first, second] = await Promise.all([
    billing.buyPackage('user-a', { identifier: 'monthly' }),
    billing.buyPackage('user-b', { identifier: 'annual' }),
    billing.clearBillingIdentity(),
  ]);
  assert.equal(first.customerInfo.identity, 'user-a');
  assert.equal(second.customerInfo.identity, 'user-b');
  assert.equal(calls.at(-1)[0], 'logout');
  await assert.rejects(billing.buyPackage('', { identifier: 'monthly' }));
});

test('debug builds use Test Store and release builds reject Test Store keys', async () => {
  const dev = fixture('android', 'test_development', 'dev', true);
  await dev.billing.loadBilling('user-a');
  assert.equal(dev.calls.key, 'test_development');
  for (const config of [
    fixture('android', 'goog_key', 'dev', true),
    fixture('android', 'goog_key', 'dev'),
    fixture('android', 'test_dev', 'dev', false, true),
    fixture('ios', 'test_stage', 'stage', false, true),
    fixture('android', 'test_prod', 'prod', false, true),
  ]) {
    assert.ok(config.billing.billingUnavailableReason());
    await assert.rejects(config.billing.loadBilling('user-a'));
    assert.equal(config.calls.length, 0);
  }
});

test('installed dev and stage builds cannot call the native purchase SDK, including legacy opt-in profiles', async () => {
  for (const env of ['dev', 'stage']) for (const [platform, key] of [['android', 'goog_key'], ['ios', 'appl_key']]) {
    for (const sandboxFlag of [false, true]) for (const licenseTest of [false, true]) {
      const { billing, calls } = fixture(platform, key, env, false, sandboxFlag, licenseTest);
      assert.equal(billing.billingTestMode(), 'session-preview');
      assert.match(billing.billingUnavailableReason(), /session-only/);
      await assert.rejects(billing.loadBilling('tester'));
      await assert.rejects(billing.buyPackage('tester', { identifier: 'monthly' }));
      await assert.rejects(billing.restoreBilling('tester'));
      await billing.clearBillingIdentity();
      assert.equal(calls.length, 0);
    }
  }
});

test('production Android and Apple use their platform keys for real purchases', async () => {
  for (const [platform, key] of [['android', 'goog_key'], ['ios', 'appl_key']]) {
    const { billing, calls } = fixture(platform, key, 'prod');
    assert.equal(billing.billingTestMode(), null);
    await billing.buyPackage('user-a', { identifier: 'monthly' });
    assert.equal(calls.key, key);
    assert.deepEqual(calls.at(-1), ['purchase', 'user-a']);
  }
});

test('dev and stage debug builds can use the public Test Store key supplied by the backend', async () => {
  for (const environment of ['dev', 'stage']) {
    const { billing, calls } = fixture('android', '', environment, true);
    await assert.rejects(billing.loadBilling('user-a', 'sk_private'));
    await billing.buyPackage('user-a', { identifier: 'monthly' }, 'test_public');
    assert.equal(calls.key, 'test_public');
  }
  const { billing, calls } = fixture('android', '', 'stage', false);
  await assert.rejects(billing.loadBilling('user-a', 'test_public'));
  assert.equal(calls.length, 0);
});

test('checkout reports configuration, store confirmation and missing premium separately', async () => {
  const { billing } = fixture('android', 'goog_key', 'prod');
  const steps = [];
  await billing.buyPackage('user-a', { identifier: 'monthly' }, undefined, (...step) => steps.push(step));
  assert.ok(steps.some(([name, state]) => name === 'Initialize RevenueCat with billing account' && state === 'ok'));
  assert.ok(steps.some(([name, state]) => name === 'Open checkout and receive store confirmation' && state === 'ok'));
  assert.ok(steps.some(([name, state]) => name === 'Check purchase premium entitlement' && state === 'failed'));
});
