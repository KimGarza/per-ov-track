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
test('local debug browsers work with missing env; native, release, remote and production never bypass',()=>{
 for(const platform of ['web','android','ios']) for(const environment of ['dev','stage','prod',undefined]) for(const debug of [true,false]) for(const hostname of ['localhost','127.0.0.1','[::1]','example.com']) {
  const access=load('src/services/developmentAccess.ts',{__DEV__:debug,process:{env:{EXPO_PUBLIC_APP_ENV:environment}},window:{location:{hostname}},require:()=>({Platform:{OS:platform}})});
  const expected=platform==='web'&&(!environment||environment==='dev')&&debug&&hostname!=='example.com';
  assert.equal(access.isDevelopmentBrowser(),expected);
  assert.equal(Object.keys(access.developmentBrowserHeaders()).length,expected?1:0);
 }
});
test('local bypass never calls failing billing backend; other builds must verify and signed-out users stay locked',async()=>{
 for(const local of [true,false]) {
  const {resolveSubscriptionAccess}=load('src/services/subscriptionAccess.ts',{require:()=>({isDevelopmentBrowser:()=>local})});
  let requests=0;
  const failing=async()=>{requests++;throw Error('Backend unavailable or CORS blocked');};
  assert.equal(await resolveSubscriptionAccess(undefined,failing),null);
  if(local){const access=await resolveSubscriptionAccess('signed-in-token',failing);assert.equal(access.active,true);assert.ok(Date.parse(access.expiresAt)>Date.now());assert.equal(requests,0);}
  else {await assert.rejects(resolveSubscriptionAccess('signed-in-token',failing),/unavailable/);assert.equal(requests,1);}
 }
});
