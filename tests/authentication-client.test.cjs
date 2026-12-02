const {test}=require('node:test');
const assert=require('node:assert/strict');
const ts=require('typescript');
const vm=require('node:vm');
const fs=require('node:fs');
const path=require('node:path');
function load(file,dependencies={}) {
 const exports={};
 vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(__dirname,'..',file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,AbortController,setTimeout,clearTimeout,...dependencies});return exports;
}
test('native email auth sends correct Cognito verification/recovery operations and never stores credentials',async()=>{
 const calls=[];
 const auth=load('src/services/cognito.ts',{require:name=>name.includes('authValidation')?{normalizeEmail:v=>v.trim().toLowerCase()}:{authConfig:()=>({clientId:'crimson-client',region:'us-east-1'}),toSession:tokens=>tokens},fetch:async(url,request)=>{
  calls.push({url,action:request.headers['X-Amz-Target'].split('.').at(-1),body:JSON.parse(request.body)});
  return {ok:true,json:async()=>({AuthenticationResult:{AccessToken:'access',IdToken:'id',RefreshToken:'refresh',ExpiresIn:3600}})};
 }});
 await auth.createEmailAccount(' Kim@Example.test ','SecurePassword!123');
 await auth.confirmEmailAccount('kim@example.test','123456');
 await auth.resendEmailCode('kim@example.test');
 await auth.requestPasswordReset('kim@example.test');
 await auth.confirmPasswordReset('kim@example.test','654321','ChangedPassword!123');
 const session=await auth.emailSignIn('kim@example.test','SecurePassword!123');
 assert.equal(session.idToken,'id');
 assert.deepEqual(calls.map(x=>x.action),['SignUp','ConfirmSignUp','ResendConfirmationCode','ForgotPassword','ConfirmForgotPassword','InitiateAuth']);
 assert.equal(calls[0].body.Username,'kim@example.test');
 assert.deepEqual(calls[0].body.UserAttributes,[{Name:'email',Value:'kim@example.test'}]);
 assert.equal(calls[5].body.AuthFlow,'USER_PASSWORD_AUTH');
 assert.ok(calls.every(x=>x.url==='https://cognito-idp.us-east-1.amazonaws.com/'&&x.body.ClientId==='crimson-client'));
});
test('wrong/expired confirmation codes have distinct recovery errors; challenge responses never create a session',async()=>{
 for(const [code,message] of [['CodeMismatchException','incorrect'],['ExpiredCodeException','expired'],['UserNotConfirmedException','Verify your email']]){
  const auth=load('src/services/cognito.ts',{require:name=>name.includes('authValidation')?{normalizeEmail:v=>v}:{authConfig:()=>({clientId:'client',region:'us-east-1'})},fetch:async()=>({ok:false,json:async()=>({__type:code})})});
  await assert.rejects(auth.confirmEmailAccount('a@example.test','123456'),error=>error.code===code&&error.message.includes(message));
 }
 const auth=load('src/services/cognito.ts',{require:name=>name.includes('authValidation')?{normalizeEmail:v=>v}:{authConfig:()=>({clientId:'client',region:'us-east-1'}),toSession:()=>{throw Error('Must not accept challenge');}},fetch:async()=>({ok:true,json:async()=>({ChallengeName:'SMS_MFA'})})});
 await assert.rejects(auth.emailSignIn('a@example.test','Password!123'),e=>e.code==='ChallengeRequired');
});
test('shared password policy matches the deployed 8-character Cognito requirements',()=>{
 const validation=load('utils/authValidation.ts');
 for(const password of ['Good!12','alllowercase123!','ALLUPPERCASE123!','NoNumbersHere!','NoSymbolsHere123'])assert.equal(validation.validPassword(password),false,password);
 assert.equal(validation.validPassword('CorrectPassword!123'),true);
 assert.equal(validation.validPassword('Good!123'),true);
 assert.match(fs.readFileSync(path.join(__dirname,'../infra/templates/cognito-base.yml'),'utf8'),/MinimumLength: 8[,}]/);
 assert.equal(validation.validEmail('kim@example.test'),true);assert.equal(validation.validEmail('bad email'),false);
});
