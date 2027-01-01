const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const vm=require('node:vm');const ts=require('typescript');
const exported={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(require('node:path').join(__dirname,'../utils/billingPlans.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:exported,process:{env:{}}});

const { plansForPlatform: plansFor, packageForPlan: pick, planUnavailableReasons: reasons } = exported;
const item = (identifier, packageType, price, currencyCode = 'USD') => ({ packageType, product: { identifier, currencyCode, price } });
const apple = [item('crimson_monthly', 'MONTHLY', 2.99), item('crimson_yearly', 'ANNUAL', 19.99)];
const play = [item('crimson_rhythm_access:monthly', 'MONTHLY', 2.99), item('crimson_rhythm_access:yearly', 'ANNUAL', 19.99)];
const testStore = [item('subscription_monthly_no_trial', 'MONTHLY', 2), item('yearly_subscription_no_trial', 'ANNUAL', 20)];

test('only the configured monthly and annual USD plans can be purchased; mismatched or unrelated SKUs are hidden', () => {
  for (const [platform, mode, products] of [['ios', null, apple], ['android', null, play], ['android', 'store-sandbox', play], ['ios', 'store-sandbox', apple], ['android', 'test-store', testStore], ['ios', 'test-store', testStore]]) {
    const plans = plansFor(platform, mode);
    for (const [index, plan] of plans.entries()) {
      const product = products[index];
      assert.equal(plan.catalogAmount, product.product.price);
      assert.equal(plan.amount, index === 0 ? 2.99 : 19.99);
      assert.equal(plan.price, index === 0 ? "$2.99" : "$19.99");
      assert.equal(pick(products, plan), product);
      assert.equal(pick([item(product.product.identifier, plan.type, 99)], plan), undefined);
      assert.equal(pick([item('unapproved', plan.type, plan.amount)], plan), undefined);
      assert.equal(pick([item(product.product.identifier, plans[1-index].type, plan.amount)], plan), undefined);
      assert.equal(pick([products[1-index]], plan), undefined);
    }
  }
});

test('Google Play matches the full base plan ID, not just the shared subscription ID', () => {
  const [monthly, yearly] = plansFor('android', 'store-sandbox');
  assert.equal(pick(play, monthly), play[0]);
  assert.equal(pick(play, yearly), play[1]);
  for (const plan of [monthly, yearly]) {
    assert.equal(pick([item('crimson_rhythm_access', plan.type, plan.amount)], plan), undefined);
    assert.equal(pick([item('crimson_rhythm_access:unapproved', plan.type, plan.amount)], plan), undefined);
    assert.equal(pick([item('crimson_rhythm_access:monthly:offer', plan.type, plan.amount)], plan), undefined);
  }
  assert.equal(pick([item('crimson_rhythm_access:yearly', 'MONTHLY', 2.99)], monthly), undefined);
  assert.equal(pick([item('crimson_rhythm_access:monthly', 'ANNUAL', 19.99)], yearly), undefined);
});

test('store modes never accidentally select a product from another store or web', () => {
  for (const [platform, mode, wrong] of [['ios', null, play], ['android', null, apple], ['android', 'store-sandbox', testStore], ['ios', 'store-sandbox', testStore], ['android', 'test-store', play], ['ios', 'test-store', apple], ['web', null, [...play, ...apple, ...testStore]]]) {
    for (const plan of plansFor(platform, mode)) assert.equal(pick(wrong, plan), undefined);
  }
});

test('unavailable plan diagnostics include exact expected and returned catalog IDs, package types and prices', () => {
  const [monthly] = plansFor('android', 'store-sandbox');
  assert.equal(reasons(play, monthly).length, 0);
  assert.match(reasons([], monthly).join(' '), /No packages.*crimson_rhythm_access:monthly/);
  const wrongId = reasons([item('wrong', 'MONTHLY', 2.99)], monthly).join(' ');
  assert.match(wrongId, /Expected crimson_rhythm_access:monthly.*MONTHLY.*USD 2\.99/);
  assert.match(wrongId, /Received wrong.*MONTHLY.*USD 2\.99/);
  const wrongTypeAndPrice = reasons([item('crimson_rhythm_access:monthly', 'ANNUAL', 9)], monthly).join(' ');
  assert.match(wrongTypeAndPrice, /package type does not match/);
  assert.match(wrongTypeAndPrice, /price does not match/);
  assert.match(wrongTypeAndPrice, /Received crimson_rhythm_access:monthly.*ANNUAL.*USD 9/);
});

test('session previews and localhost share the retail schedule without a store purchase', () => {
  for (const platform of ['web', 'android', 'ios']) {
    for (const [index, plan] of plansFor(platform, 'session-preview').entries()) {
      assert.equal(plan.price, index === 0 ? '$2.99' : '$19.99');
      assert.equal(plan.catalogAmount, plan.amount);
    }
  }
  const [monthly] = plansFor('android');
  assert.equal(pick([item('crimson_rhythm_access:monthly', 'MONTHLY', 2)], monthly), undefined);
});
