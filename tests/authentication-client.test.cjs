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

test('signed-in password recovery uses account routes and shows the service retry time', async () => {
 const ApiError = class extends Error {
  constructor(status, retryAfterSeconds) {
   super('Recovery failed');
   this.status = status;
   this.retryAfterSeconds = retryAfterSeconds;
  }
 };
 const AuthenticationError = class extends Error {
  constructor(code, message) { super(message); this.code = code; }
 };
 const calls = [];
 const token = 'signed-in-token';
 const { getPasswordSignInMethods, requestRecoveryCode, createRecoveryAttempt } = load('src/services/passwordRecovery.ts', {
  require(name) {
   if (name === './api') return {
    ApiError,
    async apiGet(route, options) {
     calls.push(route);
     assert.equal(options.token, token);
     return { methods: ['google', 'native'] };
    },
    async apiPost(route, body, options) {
     calls.push(route);
     assert.equal(options.token, token);
     assert.equal(body.email, undefined);
     assert.equal(body.purpose, undefined);
     if (route.endsWith('/start')) throw new ApiError(429, 37);
     if (route.endsWith('/verify')) return { grant: 'a'.repeat(43) };
     assert.equal(body.grant, 'a'.repeat(43));
    },
   };
   if (name === './cognito') return { AuthenticationError };
   return load('utils/authValidation.ts');
  },
 });
 assert.deepEqual((await getPasswordSignInMethods(token)).methods, ['google', 'native']);
 await assert.rejects(requestRecoveryCode('kim@example.test', 'reset', token),
  { code: 'RecoveryRateLimited', message: 'Too many requests. Try again in 37 sec.' });
 await createRecoveryAttempt().complete('kim@example.test', '12345678', 'Good!123', 'reset', token);
 assert.deepEqual(calls, [
  '/users/me/password-reset', '/users/me/password-reset/start',
  '/users/me/password-reset/verify', '/users/me/password-reset/complete',
 ]);
});

test('email and password validation enforce their length boundaries', () => {
 const { normalizeEmail, validEmail, validPassword } = load('utils/authValidation.ts');
 const suffix = '@example.test';
 for (const [length, valid] of [[253, true], [254, true], [255, false]]) {
  assert.equal(validEmail('a'.repeat(length - suffix.length) + suffix), valid);
 }
 assert.equal(normalizeEmail('  Test@Example.TEST  '), 'test@example.test');
 for (const email of ['', ' ', 'test@@example.test', 'test@example', 'test mail@example.test']) {
  assert.equal(validEmail(normalizeEmail(email)), false);
 }
 for (const [length, valid] of [[7, false], [8, true], [255, true], [256, true], [257, false]]) {
  assert.equal(validPassword('Aa1!' + 'x'.repeat(length - 4)), valid);
 }
});

function sessionFixture({ refreshAsync, revokeAsync, raw = null, now = Date.now() } = {}) {
 const storage = [];
 const reports = [];
 const service = load('src/services/auth.ts', {
  Error,
  Date: { now: () => now },
  atob,
  process: { env: { EXPO_PUBLIC_COGNITO_DOMAIN: 'pool.auth.us-east-1.amazoncognito.com', EXPO_PUBLIC_COGNITO_CLIENT_ID: 'test' } },
  require(name) {
   if (name === 'expo-auth-session') return { refreshAsync, revokeAsync };
   if (name === 'expo-secure-store') return {
    getItemAsync: async () => raw,
    setItemAsync: async (_, serialized) => storage.push(JSON.parse(serialized)),
    deleteItemAsync: async () => storage.push(null),
   };
   if (name === 'react-native') return { Platform: { OS: 'ios' } };
   if (name === 'expo-constants') return { default: {}, ExecutionEnvironment: { StoreClient: 'expo' } };
   if (name === 'expo-linking') return {};
   if (name === './diagnostics') return { reportError: stage => reports.push(stage) };
   throw Error(name);
  },
 });
 return { service, storage, reports };
}

const expiredSession = { accessToken: 'old-access', idToken: 'old-id', refreshToken: 'refresh', expiresAt: 0 };

test('concurrent token refreshes share one provider request and store the refreshed session once', async () => {
 let requests = 0;
 let finish;
 const { service, storage } = sessionFixture({ refreshAsync: () => {
  requests++;
  return new Promise(resolve => { finish = resolve; });
 } });
 const first = service.refreshSession(expiredSession);
 const second = service.refreshSession(expiredSession);
 assert.equal(first, second);
 assert.equal(requests, 1);
 finish({ accessToken: 'new-access', idToken: 'new-id', expiresIn: 3600 });
 const refreshed = await first;
 assert.equal(refreshed.idToken, 'new-id');
 assert.equal(refreshed.refreshToken, 'refresh');
 assert.equal(storage.length, 1);
 assert.equal(storage[0].idToken, 'new-id');
});

test('a revoked session cannot be restored by a token refresh that finishes after invalidation', async () => {
 let finish;
 const { service, storage } = sessionFixture({ refreshAsync: () => new Promise(resolve => { finish = resolve; }) });
 const pending = service.refreshSession(expiredSession);
 service.invalidateSessions();
 await service.saveSession(null);
 finish({ accessToken: 'new-access', idToken: 'new-id' });
 assert.equal(await pending, null);
 assert.deepEqual(storage, [null]);
});

test('session recovery handles corrupt storage, provider rejection, and temporary network failures', async () => {
 const corrupt = sessionFixture({ raw: '{not-json' });
 assert.equal(await corrupt.service.loadSession(), null);
 assert.deepEqual(corrupt.storage, [null]);

 for (const [message, expected] of [['refresh token revoked', null], ['network timeout', expiredSession]]) {
  const { service, storage } = sessionFixture({ refreshAsync: async () => { throw Error(message); } });
  assert.equal(await service.refreshSession(expiredSession), expected);
  assert.deepEqual(storage, expected ? [] : [null]);
 }
});

test('remote revocation failure still clears local storage and signed-out notices are consumed once', async () => {
 const { service, storage, reports } = sessionFixture({ revokeAsync: async () => { throw Error('network timeout'); } });
 await service.revokeSession(expiredSession);
 assert.deepEqual(storage, [null]);
 assert.deepEqual(reports, ['auth.cognito-revocation']);
 service.setSignedOutNotice('Deletion is still processing.');
 assert.equal(service.takeSignedOutNotice(), 'Deletion is still processing.');
 assert.equal(service.takeSignedOutNotice(), undefined);
});

test('destructive account actions recognize the recent-authentication time boundaries', () => {
 const now = 1_800_000_000;
 const { service } = sessionFixture({ now: now * 1000 });
 const claimsToken = claims => `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;
 for (const [offset, recent] of [[-301, false], [-300, true], [0, true], [30, true], [31, false]]) {
  assert.equal(service.hasRecentAuthentication(claimsToken({ auth_time: now + offset })), recent);
 }
 assert.equal(service.hasRecentAuthentication(claimsToken({})), false);
 assert.equal(service.hasRecentAuthentication('invalid'), false);
});

test("native store builds sharing a package name isolate Cognito sessions by client ID", async () => {
 const data = new Map([["crimson-rhythm-session", JSON.stringify(expiredSession)]]);
 const make = clientId => load("src/services/auth.ts", {
  process: { env: { EXPO_PUBLIC_COGNITO_DOMAIN: "pool.auth.us-east-1.amazoncognito.com", EXPO_PUBLIC_COGNITO_CLIENT_ID: clientId } },
  require(name) {
   if (name === "expo-auth-session" || name === "expo-linking") return {};
   if (name === "expo-constants") return { default: {}, ExecutionEnvironment: { StoreClient: "expo" } };
   if (name === "react-native") return { Platform: { OS: "android" } };
   if (name === "./diagnostics") return { reportError() {} };
   if (name === "expo-secure-store") return {
    getItemAsync: async key => data.get(key) ?? null,
    setItemAsync: async (key, value) => { data.set(key, value); },
    deleteItemAsync: async key => { data.delete(key); },
   };
   throw Error(name);
  },
 });
 const dev = make("dev-client"), stage = make("stage-client"), prod = make("prod-client");
 assert.equal(await dev.loadSession(), null);
 assert.equal(await stage.loadSession(), null);
 await dev.saveSession({ ...expiredSession, idToken: "dev-id" });
 await stage.saveSession({ ...expiredSession, idToken: "stage-id" });
 assert.equal((await dev.loadSession()).idToken, "dev-id");
 assert.equal((await stage.loadSession()).idToken, "stage-id");
 assert.equal(await prod.loadSession(), null);
 await stage.saveSession(null);
 assert.equal(await stage.loadSession(), null);
 assert.equal((await dev.loadSession()).idToken, "dev-id");
 assert.ok(data.has("crimson-rhythm-session"));
});
