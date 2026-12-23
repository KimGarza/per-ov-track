const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
const path=require('node:path');
function load(file,context){
 const exports={};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,...context});
 return exports;
}
test('only dev web can activate the deliberate subscription preview',()=>{
 for(const platform of ['web','android','ios']) for(const environment of ['dev','stage','prod',undefined]) for(const debug of [true,false]) {
  const access=load('src/services/developmentAccess.ts',{__DEV__:debug,process:{env:{EXPO_PUBLIC_APP_ENV:environment}},window:{},require:()=>({Platform:{OS:platform}})});
  assert.equal(access.canTrySubscriptionPreview(),platform==='web'&&environment==='dev');
  assert.equal(access.canDismissAndroidDevPaywall(),platform==='android'&&environment==='dev'&&debug);
  assert.equal(access.developmentBrowserHeaders,undefined);
  assert.equal(access.isDevelopmentBrowser,undefined);
 }
});
test('all signed-in builds consult the server; missing tokens never grant access',async()=>{
 const {resolveSubscriptionAccess}=load('src/services/subscriptionAccess.ts',{});
 let requests=0;
 const verify=async()=>{requests++;return {active:true,accessKind:'free'};};
 assert.equal(await resolveSubscriptionAccess(undefined,verify),null);
 assert.equal(requests,0);
 assert.equal((await resolveSubscriptionAccess('signed-in-token',verify)).accessKind,'free');
 assert.equal(requests,1);
 await assert.rejects(resolveSubscriptionAccess('signed-in-token',async()=>{throw Error('Backend unavailable');}),/unavailable/);
});

test('local Android can close the paywall with a dev-stage URL and no explicit environment',()=>{
 const native = { Platform: { OS: 'android' } };
 for (const stage of ['dev', 'stage', 'prod']) {
  const f=load('src/services/developmentAccess.ts',{__DEV__:true,process:{env:{EXPO_PUBLIC_API_URL:'https://example.test/'+stage}},require:()=>native});
  assert.equal(f.canDismissAndroidDevPaywall(),stage==='dev');
 }
});
