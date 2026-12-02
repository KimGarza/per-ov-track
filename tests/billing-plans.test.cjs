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
