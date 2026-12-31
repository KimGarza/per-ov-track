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
test('only local dev browsers simulate billing; dev native builds can open the tools',()=>{
 for(const platform of ['web','android','ios']) for(const environment of ['dev','stage','prod',undefined]) for(const debug of [true,false]) for(const hostname of ['localhost','127.0.0.1','hosted.example']) {
  const access=load('src/services/developmentAccess.ts',{__DEV__:debug,process:{env:{EXPO_PUBLIC_APP_ENV:environment}},window:{location:{hostname}},require:()=>({Platform:{OS:platform}})});
  const local=platform==='web'&&debug&&environment==='dev'&&hostname!=='hosted.example';
  assert.equal(access.usesLocalBillingSimulation(),local);
  assert.equal(access.canUseDevShortcuts(),local||(platform!=='web'&&debug&&environment==='dev'));
 }
});
test('billing preview can opt into installed release-mode dev builds only',()=>{
 for(const platform of ['web','android','ios']) for(const environment of ['dev','stage','prod',undefined]) for(const debug of [true,false]){
  const access=load('src/services/developmentAccess.ts',{__DEV__:debug,process:{env:{EXPO_PUBLIC_APP_ENV:environment}},window:{location:{hostname:'localhost'}},require:()=>({Platform:{OS:platform}})});
  const native=platform==='android'||platform==='ios';
  assert.equal(access.canUseDevShortcuts(true),environment==='dev'&&(native||debug));
  assert.equal(access.canUseDevShortcuts(),environment==='dev'&&debug);
 }
});
test('a localhost dev build can infer dev billing from the configured API stage',()=>{
 for(const environment of [undefined,'stage','prod']) for(const stage of ['dev','stage','prod']){
  const access=load('src/services/developmentAccess.ts',{__DEV__:true,process:{env:{EXPO_PUBLIC_APP_ENV:environment,EXPO_PUBLIC_API_URL:'https://api.example.test/'+stage}},window:{location:{hostname:'localhost'}},require:()=>({Platform:{OS:'web'}})});
  assert.equal(access.usesLocalBillingSimulation(),!environment&&stage==='dev');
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
