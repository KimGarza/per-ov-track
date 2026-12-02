const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ts=require('typescript');
test('only a debug web build explicitly configured as dev requests the browser bypass',()=>{
 const source=fs.readFileSync(require('node:path').join(__dirname,'../src/services/developmentAccess.ts'),'utf8');
 for(const platform of ['web','android','ios']) for(const environment of ['dev','stage','prod',undefined]) for(const debug of [true,false]) {
  const exports={};
  vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,__DEV__:debug,process:{env:{EXPO_PUBLIC_APP_ENV:environment}},require:()=>({Platform:{OS:platform}})});
  assert.equal(Object.keys(exports.developmentBrowserHeaders()).length,platform==='web'&&environment==='dev'&&debug?1:0);
 }
});
