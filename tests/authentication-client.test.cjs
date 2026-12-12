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
test('native email auth completes signup verification with the returned Cognito session',async()=>{
 const calls=[];
 const auth=load('src/services/cognito.ts',{require:name=>name.includes('authValidation')?{normalizeEmail:v=>v.trim().toLowerCase()}:{authConfig:()=>({clientId:'crimson-client',region:'us-east-1'}),toSession:tokens=>tokens},fetch:async(url,request)=>{
  calls.push({url,action:request.headers['X-Amz-Target'].split('.').at(-1),body:JSON.parse(request.body)});
  return {ok:true,json:async()=>({AuthenticationResult:{AccessToken:'access',IdToken:'id',RefreshToken:'refresh',ExpiresIn:3600}})};
 }});
 await auth.createEmailAccount(' Kim@Example.test ','SecurePassword!123');
 await auth.confirmEmailAccount('kim@example.test','123456','signup-session');
 await auth.resendEmailCode('kim@example.test');
 await auth.signInAfterConfirmation('kim@example.test','confirmation-session');
 const session=await auth.emailSignIn('kim@example.test','SecurePassword!123');
 assert.equal(session.idToken,'id');
 assert.deepEqual(calls.map(x=>x.action),['SignUp','ConfirmSignUp','ResendConfirmationCode','InitiateAuth','InitiateAuth']);
 assert.equal(calls[0].body.Username,'kim@example.test');
 assert.deepEqual(calls[0].body.UserAttributes,[{Name:'email',Value:'kim@example.test'}]);
 assert.equal(calls[1].body.Session,'signup-session');
 assert.equal(calls[3].body.AuthFlow,'USER_AUTH');
 assert.equal(calls[3].body.Session,'confirmation-session');
 assert.equal(calls[3].body.AuthParameters.PASSWORD,undefined);
 assert.equal(calls[4].body.AuthFlow,'USER_PASSWORD_AUTH');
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
 assert.deepEqual(Array.from(validation.missingPasswordRules('Good!123')), []);
 assert.deepEqual(Array.from(validation.missingPasswordRules('Good1234')), ['Add a symbol.']);
 assert.match(fs.readFileSync(path.join(__dirname,'../infra/templates/cognito-base.yml'),'utf8'),/MinimumLength: 8[,}]/);
 assert.equal(validation.validEmail('kim@example.test'),true);assert.equal(validation.validEmail('bad email'),false);
});

test('a rejected password keeps the reset grant, but an expired grant requires verification again', async () => {
 const ApiError = class extends Error {
  constructor(status) { super('Recovery failed'); this.status = status; }
 };
 const AuthenticationError = class extends Error {
  constructor(code, message) { super(message); this.code = code; }
 };
 const email = 'kim@example.test';
 const verifiedGrants = ['a'.repeat(43), 'b'.repeat(43)];
 const submittedGrants = [];
 let verifications = 0;
 const validation = load('utils/authValidation.ts');
 const { createRecoveryAttempt } = load('src/services/passwordRecovery.ts', {
  require(name) {
   if (name === './api') return { ApiError, async apiPost(route, body) {
    assert.equal(body.email, email);
    if (route === '/auth/password-reset/verify') {
     verifications++;
     if (verifications > 1 && body.code === '12345678') throw new ApiError(400);
     return { grant: verifiedGrants[verifications === 1 ? 0 : 1] };
    }
    assert.equal(route, '/auth/password-reset/complete');
    submittedGrants.push(body.grant);
    if (submittedGrants.length === 1) throw new ApiError(422);
    if (submittedGrants.length === 2) throw new ApiError(400);
   } };
   if (name === './cognito') return { AuthenticationError };
   if (name === '@/utils/authValidation') return validation;
   throw Error(name);
  },
 });
 const attempt = createRecoveryAttempt();
 await assert.rejects(attempt.complete(email, '12345678', 'weak'), { code: 'InvalidPassword' });
 await assert.rejects(attempt.complete(email, '12345678', 'Good!123'), { code: 'InvalidResetGrant' });
 assert.equal(verifications, 1);
 assert.deepEqual(submittedGrants, [verifiedGrants[0], verifiedGrants[0]]);
 await assert.rejects(attempt.complete(email, '12345678', 'Good!123'), { code: 'InvalidRecoveryCode' });
 assert.equal(submittedGrants.length, 2);
 await attempt.complete(email, '87654321', 'Good!123');
 assert.equal(verifications, 3);
 assert.equal(submittedGrants[2], verifiedGrants[1]);
});
