const {test}=require('node:test');
const assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const fs=require('node:fs');
const path=require('node:path');
test('verified email gets one 72-hour window, survives deletion, and RLS denies expired/recreated accounts until paid',async()=>{
 const {verifyAndSaveAccess,entitledPool}=await import('../server/api/subscription-access.mjs');
 const {emailAccessKey,provisionAccount}=await import('../server/api/accounts.mjs');
 const db=new PGlite();
 try {
  const dir=path.join(__dirname,'../server/api/migrations');
  for(const name of fs.readdirSync(dir).filter(n=>n.endsWith('.sql')).sort())await db.exec(fs.readFileSync(path.join(dir,name),'utf8'));
  const adapter={connect:async()=>({query:db.query.bind(db),release(){}})};
  const secret='stable-server-secret-abcdefghijklmnopqrstuvwxyz';
  const args={db:adapter,userId:'original-sub',email:' Kim@Example.test ',emailVerified:true,freeAccessKey:secret,environment:'prod'};
  const first=await verifyAndSaveAccess(args);
  assert.equal(first.active,true);assert.equal(first.subscriptionActive,false);assert.equal(first.accessKind,'free');assert.equal(first.planPromptSeen,false);
  const original=(await db.query('SELECT * FROM free_access_windows')).rows[0];
  assert.equal(original.email_key,emailAccessKey('kim@example.test',secret));
  assert.equal(Date.parse(original.expires_at)-Date.parse(original.started_at),72*60*60*1000);
  assert.equal((await db.query("SELECT column_name FROM information_schema.columns WHERE table_name='free_access_windows'")).rows.some(x=>['email','user_id'].includes(x.column_name)),false);
  const paid=entitledPool(adapter,'original-sub','prod');
  await paid.query("INSERT INTO cycle_profiles(user_id) SELECT id FROM users WHERE cognito_sub='original-sub'");
  assert.equal((await paid.query('SELECT * FROM cycle_profiles')).rows.length,1);
  await db.query("UPDATE users SET plan_prompt_seen=true WHERE cognito_sub='original-sub'");
  assert.equal((await verifyAndSaveAccess(args)).planPromptSeen,true);
  await db.query("DELETE FROM users WHERE cognito_sub='original-sub'");
  assert.equal((await db.query('SELECT * FROM free_access_windows')).rows.length,1);
  const recreated=await verifyAndSaveAccess({...args,userId:'new-sub',email:'KIM@example.test'});
  const history = await db.query(`SELECT event, email_key, count(*)::int AS count
    FROM account_lifecycle_history GROUP BY event,email_key ORDER BY event`);
  assert.deepEqual(history.rows, [
    { event:'created', email_key:original.email_key, count:2 },
    { event:'deleted', email_key:original.email_key, count:1 },
  ]);
  assert.equal(Date.parse(recreated.freeAccessEndsAt),Date.parse(original.expires_at));
  await db.query("UPDATE free_access_windows SET started_at=NOW()-INTERVAL '73 hours',expires_at=NOW()-INTERVAL '1 hour'");
  const expired=await verifyAndSaveAccess({...args,userId:'new-sub'});
  assert.equal(expired.active,false);assert.equal(expired.accessKind,'none');
  const renewed=entitledPool(adapter,'new-sub','prod');
  await assert.rejects(renewed.query("INSERT INTO cycle_profiles(user_id) SELECT id FROM users WHERE cognito_sub='new-sub'"),/row-level security/);
  const sandbox = {
   ...args, userId: 'new-sub', apiKey: 'secret',
   fetchImpl: async () => ({ ok: true, json: async () => ({ subscriber: {
    entitlements: { premium: { product_identifier: 'crimson_monthly', expires_date: new Date(Date.now() + 86400000).toISOString() } },
    subscriptions: { crimson_monthly: { store: 'app_store', is_sandbox: true } },
   } }) }),
  };
  for (const environment of ['dev', 'stage']) {
   const verified = await verifyAndSaveAccess({ ...sandbox, environment });
   assert.equal(verified.subscriptionActive, true);
   assert.equal(verified.accessKind, 'subscription');
   assert.equal((await entitledPool(adapter, 'new-sub', environment).query('SELECT * FROM cycle_profiles')).rows.length, 0);
   await assert.rejects(renewed.query("INSERT INTO cycle_profiles(user_id) SELECT id FROM users WHERE cognito_sub='new-sub'"), /row-level security/);
   await entitledPool(adapter, 'new-sub', environment).query("INSERT INTO cycle_profiles(user_id) SELECT id FROM users WHERE cognito_sub='new-sub'");
   await db.query("DELETE FROM cycle_profiles WHERE user_id=(SELECT id FROM users WHERE cognito_sub='new-sub')");
  }
  assert.equal((await verifyAndSaveAccess(sandbox)).subscriptionActive, false);
  // A valid paid subscription overrides expiry, never the client/device clock.
  const subscribed=await verifyAndSaveAccess({...args,userId:'new-sub',apiKey:'secret',fetchImpl:async()=>({ok:true,json:async()=>({subscriber:{entitlements:{premium:{product_identifier:'crimson_monthly',expires_date:new Date(Date.now()+86400000).toISOString()}},subscriptions:{crimson_monthly:{store:'app_store',is_sandbox:false}}}})})});
  assert.equal(subscribed.subscriptionActive,true);assert.equal(subscribed.accessKind,'subscription');
  await renewed.query("INSERT INTO cycle_profiles(user_id) SELECT id FROM users WHERE cognito_sub='new-sub'");
  assert.equal((await renewed.query('SELECT * FROM cycle_profiles')).rows.length,1);
  const unverified=await verifyAndSaveAccess({...args,userId:'unverified',email:'other@example.test',emailVerified:false});
  assert.equal(unverified.active,false);
  assert.equal((await db.query('SELECT * FROM free_access_windows')).rows.length,1);
  // A verified method joins the existing account without replacing billing.
  await db.query('BEGIN');
  const distinct=await provisionAccount({query:db.query.bind(db)},{sub:'another-sub',email:'kim@example.test',email_verified:true});
  await db.query('COMMIT');
  assert.equal(distinct.created,false);
  assert.equal(distinct.user.cognito_sub,'new-sub');
  await db.query("UPDATE users SET account_status='disabled' WHERE cognito_sub='new-sub'");
  assert.equal((await renewed.query('SELECT * FROM cycle_profiles')).rows.length,0);
 } finally {await db.close();}
});

test('identity records preserve first login names and refuse provider ownership conflicts',async()=>{
 const {provisionAccount}=await import('../server/api/accounts.mjs');
 const db=new PGlite();
 try {
  const dir=path.join(__dirname,'../server/api/migrations');
  for(const name of fs.readdirSync(dir).filter(n=>n.endsWith('.sql')).sort())await db.exec(fs.readFileSync(path.join(dir,name),'utf8'));
  const client={query:db.query.bind(db)};
  await db.query('BEGIN');
  const original=await provisionAccount(client,{sub:'apple-user',email:'private@privaterelay.appleid.com',email_verified:'true',name:'My Name',identities:JSON.stringify([{providerName:'SignInWithApple',userId:'stable-apple-id'}])});
  await db.query('COMMIT');
  assert.equal(original.user.display_name,'My Name');
  await db.query('BEGIN');
  const returning=await provisionAccount(client,{sub:'apple-user',email:'private@privaterelay.appleid.com',email_verified:true});
  await db.query('COMMIT');
  assert.equal(returning.created,false);assert.equal(returning.user.display_name,'My Name');
  await db.query('BEGIN');
  await assert.rejects(provisionAccount(client,{sub:'different-sub',email:'different@example.test',email_verified:true,identities:[{providerName:'SignInWithApple',userId:'stable-apple-id'}]}),/another account/);
  await db.query('ROLLBACK');
  assert.equal((await db.query('SELECT count(*) AS count FROM users')).rows[0].count,1);
 }finally{await db.close();}
});

test('linked provider claims preserve the native user and billing identity', async () => {
 const {provisionAccount}=await import('../server/api/accounts.mjs');
 const db=new PGlite();
 try {
  const dir=path.join(__dirname,'../server/api/migrations');
  for(const name of fs.readdirSync(dir).filter(n=>n.endsWith('.sql')).sort())await db.exec(fs.readFileSync(path.join(dir,name),'utf8'));
  const claims={sub:'existing-native-sub',email:'user@gmail.com',email_verified:true,'cognito:username':'native-user'};
  const client={query:db.query.bind(db)};
  await db.query('BEGIN');
  const baseline=await provisionAccount(client,claims);
  await db.query("INSERT INTO cycle_day_entries(id,user_id,entry_date,diary) VALUES(gen_random_uuid(),$1,'2026-11-01','existing note')",[baseline.user.id]);
  await db.query('COMMIT');

  // Cognito may issue different subjects for social identities. Both must
  // resolve to the same account without changing its billing or diary.
  const addMethod = async (sub, providerName, userId) => {
    await db.query('BEGIN');
    const result = await provisionAccount(client, {
      ...claims, sub, 'cognito:username': providerName + '_source', identities: [{ providerName, userId }],
    });
    await db.query('COMMIT');
    return result;
  };
  const google = await addMethod('google-pool-sub', 'Google', 'google-subject');
  const linked = await addMethod('apple-pool-sub', 'SignInWithApple', 'apple-subject');
  assert.equal(google.user.id, baseline.user.id);
  assert.equal(linked.created,false);
  assert.equal(linked.user.id,baseline.user.id);
  assert.equal(linked.user.billing_id,baseline.user.billing_id);
  assert.equal((await db.query('SELECT count(*) AS count FROM users')).rows[0].count,1);
  assert.deepEqual(
    (await db.query('SELECT provider FROM account_sign_in_methods WHERE user_id=$1 ORDER BY provider', [baseline.user.id])).rows.map(row => row.provider),
    ['apple', 'google', 'native'],
  );
  await db.query('BEGIN');
  await assert.rejects(provisionAccount(client, {...claims, sub:'other-native-sub'}), { code: 'ACCOUNT_LINK_CONFLICT' });
  await db.query('ROLLBACK');
  await assert.rejects(db.query("INSERT INTO users(id, cognito_sub, email) VALUES(gen_random_uuid(), 'duplicate', ' USER@GMAIL.COM ')"), { code: '23505' });
  assert.equal((await db.query('SELECT diary FROM cycle_day_entries WHERE user_id=$1',[baseline.user.id])).rows[0].diary,'existing note');
 }finally{await db.close();}
});

test('social-first accounts keep their ID after verified native enrollment', async () => {
 const {provisionAccount}=await import('../server/api/accounts.mjs');
 const db=new PGlite();
 try {
  const dir=path.join(__dirname,'../server/api/migrations');
  for(const name of fs.readdirSync(dir).filter(n=>n.endsWith('.sql')).sort())await db.exec(fs.readFileSync(path.join(dir,name),'utf8'));
  const client={query:db.query.bind(db)};
  for (const providerName of ['Google', 'SignInWithApple']) {
    const claims = {
      sub: providerName + '-pool-sub', email: providerName.toLowerCase() + '@gmail.com', email_verified: true,
      'cognito:username': providerName + '_source',
      identities: [{providerName, userId: providerName + '-provider-sub'}],
    };
    await db.query('BEGIN');
    const first = await provisionAccount(client, claims);
    assert.equal((await db.query('SELECT count(*) AS count FROM account_sign_in_methods WHERE user_id=$1', [first.user.id])).rows[0].count, 1);
    await db.query("INSERT INTO cycle_day_entries(id,user_id,entry_date,diary) VALUES(gen_random_uuid(),$1,'2026-11-01','existing note')", [first.user.id]);
    await db.query('COMMIT');
    await db.query('BEGIN');
    const linked = await provisionAccount(client, claims, {hasNativePassword:true});
    assert.equal(linked.created,false);
    assert.equal(linked.user.id,first.user.id);
    assert.equal((await db.query("SELECT count(*) AS count FROM account_sign_in_methods WHERE user_id=$1", [first.user.id])).rows[0].count, 2);
    assert.equal((await db.query('SELECT diary FROM cycle_day_entries WHERE user_id=$1', [linked.user.id])).rows[0].diary, 'existing note');
    await db.query('COMMIT');
  }
  assert.equal((await db.query('SELECT count(*) AS count FROM users')).rows[0].count, 2);
 }finally{await db.close();}
});
