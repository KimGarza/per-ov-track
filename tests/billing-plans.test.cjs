const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');const vm=require('node:vm');const ts=require('typescript');
const exported={};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(require('node:path').join(__dirname,'../utils/billingPlans.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:exported,process:{env:{}}});
test('only monthly $1.99 and annual $20 USD plans can be purchased; mismatched or unrelated SKUs are hidden',()=>{
 const {subscriptionPlans:plans,packageForPlan:pick}=exported;
 const monthly={packageType:'MONTHLY',product:{identifier:'crimson_monthly:monthly',currencyCode:'USD',price:1.99}};
 const annual={packageType:'ANNUAL',product:{identifier:'crimson_annual',currencyCode:'USD',price:20}};
 assert.equal(pick([monthly,annual],plans[0]),monthly);assert.equal(pick([monthly,annual],plans[1]),annual);
 assert.equal(pick([{...monthly,product:{...monthly.product,price:3}}],plans[0]),undefined);
 assert.equal(pick([{...monthly,product:{...monthly.product,identifier:'other'}}],plans[0]),undefined);
 assert.equal(pick([annual],plans[0]),undefined);
});

test('native USD plan matching follows the correct Apple and Android prices', () => {
  for (const [platform, amounts] of [['ios',[1.99,19.99]],['android',[2,20]]]) {
    const plans = exported.plansForPlatform(platform);
    for (let i=0;i<plans.length;i++) {
      const plan=plans[i];
      assert.equal(plan.amount,amounts[i]);
      const item={packageType:plan.type,product:{identifier:plan.id==='monthly'?'crimson_monthly':'crimson_annual',currencyCode:'USD',price:amounts[i]}};
      assert.equal(exported.packageForPlan([item],plan),item);
      assert.equal(exported.packageForPlan([{...item,product:{...item.product,price:99}}],plan),undefined);
    }
  }
});
