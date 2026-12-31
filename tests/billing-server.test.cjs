const assert = require('node:assert/strict');
const { test } = require('node:test');
const now = Date.parse('2026-11-15T12:00:00Z');
const response = (overrides = {}) => {
  const store = overrides.store ?? 'play_store';
  const id = store === 'test_store' ? 'subscription_monthly_no_trial' : store === 'app_store' ? 'crimson_monthly' : 'crimson_rhythm_access';
  const plan = store === 'play_store' ? { product_plan_identifier: 'monthly' } : {};
  return { subscriber: { entitlements: { premium: { product_identifier: id, ...plan, expires_date: '2026-12-15T12:00:00Z' } }, subscriptions: { [id]: { is_sandbox: false, store, ...plan, ...overrides } } } };
};
async function status(body, options = {}) {
  const { fetchBillingStatus } = await import('../server/api/billing.mjs');
  return fetchBillingStatus({ userId: 'cognito/user', apiKey: 'test-only', now, fetchImpl: async (url, request) => {
    assert.equal(url, 'https://api.revenuecat.com/v1/subscribers/cognito%2Fuser');
    assert.equal(request.headers.Authorization, 'Bearer test-only');
    return { ok: true, json: async () => body };
  }, ...options });
}
test('billing verifies active subscriptions and denies expired or refunded access', async () => {
  assert.equal((await status(response())).active, true);
  const expired = response(); expired.subscriber.entitlements.premium.expires_date = '2026-11-14T12:00:00Z';
  assert.equal((await status(expired)).active, false);
  assert.equal((await status(response({ refunded_at: '2026-11-15' }))).active, false);
});
test('billing handles grace periods, cancellation through paid expiry, and missing products', async () => {
  const grace = response({ grace_period_expires_date: '2026-11-16T12:00:00Z' });
  grace.subscriber.entitlements.premium.expires_date = '2026-11-14T12:00:00Z';
  assert.equal((await status(grace)).active, true);
  assert.equal((await status(response({ unsubscribe_detected_at: '2026-11-14' }))).active, true);
  assert.equal((await status({ subscriber: { entitlements: {}, subscriptions: {} } })).active, false);
  const missing = response(); missing.subscriber.subscriptions = {};
  assert.equal((await status(missing)).active, false);
});
test('sandbox subscriptions cannot unlock production; malformed responses and outages fail closed', async () => {
  assert.equal((await status(response({ is_sandbox: true }))).active, false);
  assert.equal((await status(response({ is_sandbox: true }), { testOnly: true })).active, true);
  assert.equal((await status(response(), { testOnly: true })).active, false);
  const testStore = await status(response({ store: 'test_store', is_sandbox: false }), { testOnly: true });
  assert.equal(testStore.active, true);
  assert.equal(testStore.sandbox, true);
  await assert.rejects(status({}));
  await assert.rejects(status(response(), { fetchImpl: async () => ({ ok: false }) }));
});
test('production also rejects Test Store transactions even if a sandbox flag is inconsistent', async () => {
 assert.equal((await status(response({ store: 'test_store', is_sandbox: false }))).active,false);
 const unknown = response(); unknown.subscriber.entitlements.premium.product_identifier = 'unapproved';
 unknown.subscriber.subscriptions.unapproved = { is_sandbox:false,store:'play_store' };
 assert.equal((await status(unknown)).active,false);
});


test('RevenueCat V1 verifies both exact Google base plans, including the split product/plan representation', async () => {
  const monthly = response();
  assert.equal((await status(monthly)).productId, 'crimson_rhythm_access:monthly');
  const yearly = response({ product_plan_identifier: 'yearly' });
  yearly.subscriber.entitlements.premium.product_plan_identifier = 'yearly';
  assert.equal((await status(yearly)).productId, 'crimson_rhythm_access:yearly');
  const omittedEntitlementPlan = structuredClone(yearly);
  delete omittedEntitlementPlan.subscriber.entitlements.premium.product_plan_identifier;
  assert.equal((await status(omittedEntitlementPlan)).productId, 'crimson_rhythm_access:yearly');
  const full = response();
  full.subscriber.entitlements.premium.product_identifier = 'crimson_rhythm_access:monthly';
  delete full.subscriber.entitlements.premium.product_plan_identifier;
  full.subscriber.subscriptions['crimson_rhythm_access:monthly'] = full.subscriber.subscriptions.crimson_rhythm_access;
  delete full.subscriber.subscriptions.crimson_rhythm_access;
  delete full.subscriber.subscriptions['crimson_rhythm_access:monthly'].product_plan_identifier;
  assert.equal((await status(full)).active, true);
});

test('Google Play rejects missing, unknown and conflicting base plans', async () => {
  assert.equal((await status(response({ product_plan_identifier: 'unapproved' }))).active, false);
  assert.equal((await status(response({ product_plan_identifier: undefined }))).active, false);
  assert.equal((await status(response({ product_plan_identifier: 'yearly' }))).active, false);
  const wrongStore = response();
  wrongStore.subscriber.subscriptions.crimson_rhythm_access.store = 'app_store';
  assert.equal((await status(wrongStore)).active, false);
});

test('Apple and RevenueCat Test Store use their own exact identifiers and environment checks', async () => {
  const apple = response({ store: 'app_store' });
  assert.equal((await status(apple)).active, true);
  assert.equal((await status(apple, {testOnly: true})).active, false);
  const yearly = structuredClone(apple);
  yearly.subscriber.entitlements.premium.product_identifier = 'crimson_yearly';
  yearly.subscriber.subscriptions.crimson_yearly = yearly.subscriber.subscriptions.crimson_monthly;
  delete yearly.subscriber.subscriptions.crimson_monthly;
  assert.equal((await status(yearly)).productId, 'crimson_yearly');
  const test = response({ store: 'test_store', is_sandbox: true });
  test.subscriber.entitlements.premium.product_identifier = 'yearly_subscription_no_trial';
  test.subscriber.subscriptions.yearly_subscription_no_trial = test.subscriber.subscriptions.subscription_monthly_no_trial;
  delete test.subscriber.subscriptions.subscription_monthly_no_trial;
  assert.equal((await status(test, {testOnly: true})).active, true);
  assert.equal((await status(test)).active, false);
});

test('refund and account-deletion renewal policies recognize only approved Google base plans', async () => {
  const { cancelDeletedAccountRenewals } = await import('../server/api/billing.mjs');
  const paid = response({ store_transaction_id: 'transaction', purchase_date: '2026-11-01', refunded_at: '2026-11-14', period_type: 'normal', expires_date: '2026-12-15' });
  assert.equal((await status(paid)).refunds.length, 1);
  const unknown = structuredClone(paid);
  unknown.subscriber.subscriptions.crimson_rhythm_access.product_plan_identifier = 'unapproved';
  assert.equal((await status(unknown)).refunds.length, 0);
  for (const [body, expected] of [[paid, 1], [unknown, 0]]) {
    let cancels = 0;
    await cancelDeletedAccountRenewals({ userId: 'cognito/user', apiKey: 'test-only', now, fetchImpl: async (url, request) => {
      if (request.method === 'POST') { cancels++; return { ok: true }; }
      return { ok: true, json: async () => body };
    } });
    assert.equal(cancels, expected);
  }
});

test('nonproduction verification accepts both genuine and test purchases without changing production isolation', async () => {
  for (const store of ['play_store', 'app_store']) for (const sandbox of [true, false]) {
    const body = response({ store, is_sandbox: sandbox });
    const result = await status(body, { allowSandbox: true });
    assert.equal(result.active, true);
    assert.equal(result.sandbox, sandbox);
    assert.equal((await status(body)).active, !sandbox);
  }
  assert.equal((await status(response({ store: 'test_store' }), { allowSandbox: true })).active, true);
  assert.equal((await status(response({ refunded_at: '2026-11-14' }), { allowSandbox: true })).active, false);
});
