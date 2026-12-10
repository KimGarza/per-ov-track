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
  assert.equal(Date.parse(recreated.freeAccessEndsAt),Date.parse(original.expires_at));
  await db.query("UPDATE free_access_windows SET started_at=NOW()-INTERVAL '73 hours',expires_at=NOW()-INTERVAL '1 hour'");
  const expired=await verifyAndSaveAccess({...args,userId:'new-sub'});
  assert.equal(expired.active,false);assert.equal(expired.accessKind,'none');
  const renewed=entitledPool(adapter,'new-sub','prod');
  await assert.rejects(renewed.query("INSERT INTO cycle_profiles(user_id) SELECT id FROM users WHERE cognito_sub='new-sub'"),/row-level security/);
  // A valid paid subscription overrides expiry, never the client/device clock.
  const subscribed=await verifyAndSaveAccess({...args,userId:'new-sub',apiKey:'secret',fetchImpl:async()=>({ok:true,json:async()=>({subscriber:{entitlements:{premium:{product_identifier:'crimson_monthly',expires_date:new Date(Date.now()+86400000).toISOString()}},subscriptions:{crimson_monthly:{store:'app_store',is_sandbox:false}}}})})});
  assert.equal(subscribed.subscriptionActive,true);assert.equal(subscribed.accessKind,'subscription');
  await renewed.query("INSERT INTO cycle_profiles(user_id) SELECT id FROM users WHERE cognito_sub='new-sub'");
  assert.equal((await renewed.query('SELECT * FROM cycle_profiles')).rows.length,1);
  const unverified=await verifyAndSaveAccess({...args,userId:'unverified',email:'other@example.test',emailVerified:false});
  assert.equal(unverified.active,false);
  assert.equal((await db.query('SELECT * FROM free_access_windows')).rows.length,1);
  // A second verified sign-in method attaches to the existing app account.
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
  await assert.rejects(provisionAccount(client,{sub:'different-sub',email:'other@example.test',email_verified:true,identities:[{providerName:'SignInWithApple',userId:'stable-apple-id'}]}),/another account/);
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
  const claims={sub:'existing-native-sub',email:'user@gmail.com',email_verified:true};
  const client={query:db.query.bind(db)};
  await db.query('BEGIN');
  const baseline=await provisionAccount(client,claims);
  await db.query("INSERT INTO cycle_day_entries(id,user_id,entry_date,diary) VALUES(gen_random_uuid(),$1,'2026-11-01','existing note')",[baseline.user.id]);
  await db.query('COMMIT');

  // Cognito keeps the destination subject after linking a new provider.
  await db.query('BEGIN');
  const linked=await provisionAccount(client,{...claims,identities:[
   {providerName:'Google',userId:'google-subject'},
   {providerName:'SignInWithApple',userId:'apple-subject'},
  ]});
  await db.query('COMMIT');
  assert.equal(linked.created,false);
  assert.equal(linked.user.id,baseline.user.id);
  assert.equal(linked.user.billing_id,baseline.user.billing_id);
  assert.equal((await db.query('SELECT count(*) AS count FROM users')).rows[0].count,1);
  assert.equal((await db.query("SELECT count(*) AS count FROM user_identities WHERE user_id=$1",[baseline.user.id])).rows[0].count,3);
  assert.equal((await db.query('SELECT diary FROM cycle_day_entries WHERE user_id=$1',[baseline.user.id])).rows[0].diary,'existing note');
 }finally{await db.close();}
});

test('all signup orders reuse one account and deletion/recreation history is counted once', async () => {
  const { provisionAccount, emailAccessKey, freeAccessFor } = await import('../server/api/accounts.mjs');
  const { requestDeletion, finishDeletion } = await import('../server/api/account-deletion.mjs');
  const db = new PGlite();
  try {
    const dir = path.join(__dirname,'../server/api/migrations');
    for (const file of fs.readdirSync(dir).filter(name => name.endsWith('.sql')).sort())
      await db.exec(fs.readFileSync(path.join(dir,file),'utf8'));
    const query = db.query.bind(db);
    const client = { query, release() {} };
    const adapter = { query, connect: async () => client };
    const secret = 'stable-server-secret-abcdefghijklmnopqrstuvwxyz';
    const emailKeyFor = email => emailAccessKey(email, secret);
    const provision = async claims => {
      await query('BEGIN');
      try {
        const result = await provisionAccount(client, claims, secret);
        await query('COMMIT');
        return result;
      } catch (error) {
        await query('ROLLBACK');
        throw error;
      }
    };

    for (const [index, order] of [
      ['native','google','apple'], ['google','native','apple'], ['apple','google','native'],
      ['native','apple','google'], ['google','apple','native'], ['apple','native','google'],
    ].entries()) {
      const email = `test-${index}@gmail.com`;
      let canonical;
      for (const method of order) {
        const claims = {
          sub: `${method}-${index}`, email, email_verified: true,
          'cognito:username': `${method === 'apple' ? 'SignInWithApple' : method}_${index}`,
          identities: method === 'native' ? [] : [{
            providerName: method === 'google' ? 'Google' : 'SignInWithApple', userId: `${method}-provider-${index}`,
          }],
        };
        const result = await provision(claims);
        if (!canonical) {
          assert.equal(result.created, true);
          canonical = result.user;
          await query("UPDATE users SET terms_version='existing-terms' WHERE id=$1", [canonical.id]);
        } else {
          assert.equal(result.created, false);
          assert.equal(result.user.id, canonical.id);
          assert.equal(result.user.billing_id, canonical.billing_id);
          assert.equal(result.user.terms_version, 'existing-terms');
        }
      }
      await requestDeletion(adapter, `${order[2]}-${index}`, null, emailKeyFor);
      const removed = [];
      await finishDeletion(adapter, `${order[2]}-${index}`, async sub => removed.push(sub));
      assert.equal(new Set(removed).size, 3);
      assert.equal((await query('SELECT id FROM users WHERE id=$1',[canonical.id])).rows.length, 0);
      assert.equal((await query('SELECT 1 FROM deleted_accounts WHERE email_key=$1',[emailKeyFor(email)])).rows.length, 1);
    }

    const email = 'test-0@gmail.com';
    const key = emailKeyFor(email);
    for (let cycle=1; cycle<=3; cycle++) {
      const sub = `recreated-${cycle}`;
      const { user, created } = await provision({ sub, email, email_verified:true });
      assert.equal(created, true);
      assert.ok(await freeAccessFor(client, user, { email_verified:true }, secret));
      await requestDeletion(adapter, sub, null, emailKeyFor);
      await finishDeletion(adapter, sub, async () => {});
    }
    const fourth = await provision({ sub:'recreated-4', email, email_verified:true });
    assert.equal(await freeAccessFor(client, fourth.user, { email_verified:true }, secret), null);
    await requestDeletion(adapter, 'recreated-4', null, emailKeyFor);
    await finishDeletion(adapter, 'recreated-4', async () => {});
    await query(`INSERT INTO account_recreations(account_sub,email_key)
      SELECT 'recent-'||n,$1 FROM generate_series(1,6)n`, [key]);
    assert.equal((await provision({ sub:'blocked-30',email,email_verified:true })).blocked, true);
    assert.deepEqual((await query('SELECT recreations_30_days,recreations_365_days FROM flagged_accounts WHERE email_key=$1',[key])).rows,
      [{ recreations_30_days:10, recreations_365_days:10 }]);
    await query("UPDATE account_recreations SET created_at=now()-interval '31 days' WHERE email_key=$1", [key]);
    await query(`INSERT INTO account_recreations(account_sub,email_key,created_at)
      SELECT 'yearly-'||n,$1,now()-interval '32 days' FROM generate_series(1,10)n`, [key]);
    assert.equal((await provision({ sub:'blocked-year',email,email_verified:true })).blocked, true);
    assert.deepEqual((await query('SELECT recreations_30_days,recreations_365_days FROM flagged_accounts WHERE email_key=$1',[key])).rows,
      [{ recreations_30_days:0, recreations_365_days:20 }]);
    assert.equal((await query('SELECT 1 FROM users WHERE email=$1',[email])).rows.length, 0);
    assert.equal((await query('SELECT 1 FROM account_recreations WHERE email_key=$1',[key])).rows.length, 20);
  } finally {
    await db.close();
  }
});
