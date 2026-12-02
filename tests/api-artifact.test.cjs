const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {spawnSync}=require('node:child_process');
test('packager includes new runtime modules; extracted-artifact validation catches a missing imported file',()=>{
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'crimson-package-test-'));
 try {
  const api=path.join(root,'server/api');
  fs.mkdirSync(path.join(root,'scripts'),{recursive:true});
  for(const name of ['package-api.sh','verify-api-artifact.mjs'])fs.copyFileSync(path.join(__dirname,'../scripts',name),path.join(root,'scripts',name));
  for(const folder of ['node_modules','migrations'])fs.mkdirSync(path.join(api,folder),{recursive:true});
  fs.writeFileSync(path.join(api,'package.json'),'{"type":"module"}');
  fs.writeFileSync(path.join(api,'rds-ca.pem'),'-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----');
  fs.writeFileSync(path.join(api,'migrations/011_example.sql'),'SELECT 1;');
  fs.writeFileSync(path.join(api,'new-runtime-helper.mjs'),'export const value=1;');
  fs.writeFileSync(path.join(api,'accounts.mjs'),"import {value} from './new-runtime-helper.mjs';export const ready=value;");
  fs.writeFileSync(path.join(api,'index.mjs'),"import {ready} from './accounts.mjs';export async function handler(event){if(!ready)throw Error();return {statusCode:event.requestContext.http.method==='OPTIONS'?204:401};}");
  const archive=path.join(root,'api.zip');
  const packaged=spawnSync('bash',[path.join(root,'scripts/package-api.sh'),archive],{encoding:'utf8'});
  assert.equal(packaged.status,0,packaged.stderr);
  const listing=spawnSync('unzip',['-Z1',archive],{encoding:'utf8'}).stdout;
  assert.match(listing,/accounts\.mjs/);assert.match(listing,/new-runtime-helper\.mjs/);
  const missing=spawnSync('zip',['-d',archive,'accounts.mjs'],{encoding:'utf8'});
  assert.equal(missing.status,0,missing.stderr);
  const checked=spawnSync(process.execPath,[path.join(root,'scripts/verify-api-artifact.mjs'),archive],{encoding:'utf8'});
  assert.notEqual(checked.status,0);
  assert.match(checked.stderr,/accounts\.mjs/);
 }finally{fs.rmSync(root,{recursive:true,force:true});}
});
