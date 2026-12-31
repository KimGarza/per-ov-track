const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

test('PostgreSQL RLS enforces subscription, account ownership, expiration, test isolation and no self-upgrade', async () => {
  const db = new PGlite();
  try {
    const directory=path.join(__dirname,'../server/api/migrations');
    for(const name of fs.readdirSync(directory).filter(name=>name.endsWith('.sql')).sort()) await db.exec(fs.readFileSync(path.join(directory,name),'utf8'));
    const a='11111111-1111-4111-a111-111111111111', b='22222222-2222-4222-a222-222222222222';
    await db.query('INSERT INTO users(id,cognito_sub,email) VALUES($1,$2,$3),($4,$5,$6)',[a,'sub-a','a@example.test',b,'sub-b','b@example.test']);
    assert.equal((await db.query('SELECT active FROM subscription_access WHERE user_id=$1',[a])).rows[0].active,false);
    await db.query("INSERT INTO cycle_profiles(user_id) VALUES($1),($2)",[a,b]);
    async function asPaid(sub,environment,work) {
      await db.exec('BEGIN; SET LOCAL ROLE crimson_paid_data');
      try {
        await db.query("SELECT set_config('app.cognito_sub',$1,true),set_config('app.billing_environment',$2,true)",[sub,environment]);
        const result=await work();await db.exec('COMMIT');return result;
      } catch(error) {await db.exec('ROLLBACK');throw error;}
    }
    assert.equal((await asPaid('sub-a','dev',()=>db.query('SELECT * FROM cycle_profiles'))).rows.length,0);
    await assert.rejects(asPaid('sub-a','dev',()=>db.query('INSERT INTO cycle_sync_accounts(user_id) VALUES($1)',[a])),/row-level security/);
    await db.query("UPDATE subscription_access SET active=true,access_kind='subscription',expires_at=NOW()+INTERVAL '1 hour',verified_until=NOW()+INTERVAL '5 minutes' WHERE user_id=$1",[a]);
    assert.deepEqual((await asPaid('sub-a','prod',()=>db.query('SELECT user_id FROM cycle_profiles'))).rows.map(row=>row.user_id),[a]);
    await asPaid('sub-a','prod',()=>db.query("UPDATE cycle_profiles SET cycle_length_days=30,period_length_days=4,ovulation_day=16,prediction_start='2026-12-01',use_custom_lengths=true,predictions_enabled=true WHERE user_id=$1",[a]));
    const preferences=(await asPaid('sub-a','prod',()=>db.query('SELECT ovulation_day,use_custom_lengths,predictions_enabled FROM cycle_profiles'))).rows[0];
    assert.equal(preferences.ovulation_day,16);assert.equal(preferences.use_custom_lengths,true);assert.equal(preferences.predictions_enabled,true);
    await assert.rejects(asPaid('sub-a','prod',()=>db.query('INSERT INTO cycle_sync_accounts(user_id) VALUES($1)',[b])),/row-level security/);
    await assert.rejects(asPaid('sub-a','dev',()=>db.query('UPDATE subscription_access SET active=true')),/permission denied/);
    for (const environment of ['dev','stage'])
      assert.equal((await asPaid('sub-a',environment,()=>db.query('SELECT * FROM cycle_profiles'))).rows.length,1);
    await db.query('UPDATE subscription_access SET is_sandbox=true WHERE user_id=$1',[a]);
    assert.equal((await asPaid('sub-a','prod',()=>db.query('SELECT * FROM cycle_profiles'))).rows.length,0);
    assert.equal((await asPaid('sub-a','dev',()=>db.query('SELECT * FROM cycle_profiles'))).rows.length,1);
    await db.query("UPDATE subscription_access SET expires_at=NOW()-INTERVAL '1 second' WHERE user_id=$1",[a]);
    assert.equal((await asPaid('sub-a','dev',()=>db.query('SELECT * FROM cycle_profiles'))).rows.length,0);
    await db.query("UPDATE subscription_access SET expires_at=NOW()+INTERVAL '1 hour',verified_until=NOW()-INTERVAL '1 second' WHERE user_id=$1",[a]);
    assert.equal((await asPaid('sub-a','dev',()=>db.query('SELECT * FROM cycle_profiles'))).rows.length,0);
    // Account deletion remains possible using the separate account-management connection.
    await db.query('DELETE FROM users WHERE id=$1',[a]);
    assert.equal((await db.query('SELECT * FROM subscription_access WHERE user_id=$1',[a])).rows.length,0);
  } finally {await db.close();}
});

test('server-verified purchase persists access; failed verification never grants access and refund removes it',async()=>{
 const {verifyAndSaveAccess,entitledPool,isPaidRoute}=await import('../server/api/subscription-access.mjs');
 const db=new PGlite();
 try {
  const dir=path.join(__dirname,'../server/api/migrations');
  for(const name of fs.readdirSync(dir).filter(name=>name.endsWith('.sql')).sort())await db.exec(fs.readFileSync(path.join(dir,name),'utf8'));
  const adapter={connect:async()=>({query:db.query.bind(db),release(){}})};
  let refunded=false;
  const verify=()=>verifyAndSaveAccess({db:adapter,userId:'purchase-user',environment:'dev',apiKey:'server-test-key',fetchImpl:async()=>({ok:true,json:async()=>({subscriber:{entitlements:{premium:{product_identifier:'subscription_monthly_no_trial',expires_date:new Date(Date.now()+86400000).toISOString()}},subscriptions:{subscription_monthly_no_trial:{is_sandbox:true,store:'test_store',refunded_at:refunded?'2026-12-02':null}}}})})});
  assert.equal((await verify()).active,true);
  assert.equal((await db.query('SELECT active FROM subscription_access')).rows[0].active,true);
  const paid=entitledPool(adapter,'purchase-user','dev');
  await paid.query('INSERT INTO cycle_profiles(user_id) SELECT id FROM users WHERE cognito_sub=$1',['purchase-user']);
  assert.equal((await paid.query('SELECT * FROM cycle_profiles')).rows.length,1);
  const {handleCycleSync}=await import('../server/api/cycle-sync.mjs');
  const saved=await handleCycleSync(paid,'purchase-user','POST',{mutationId:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',generation:0,baseRevision:0,entry:{date:'2000-01-01',kind:'menstrual',mood:'Calm'}});
  assert.equal(saved.statusCode,200);
  const futureEntry=await handleCycleSync(paid,'purchase-user','POST',{mutationId:'bbbbbbbb-bbbb-4bbb-abbb-bbbbbbbbbbbb',generation:0,baseRevision:1,entry:{date:'2099-01-01',kind:null,mood:'Happy'}});
  assert.equal(futureEntry.statusCode,400);
  const downloaded=await handleCycleSync(paid,'purchase-user','GET',{since:0});
  assert.equal(JSON.parse(downloaded.body).entries[0].mood,'Calm');
  assert.equal((await entitledPool(adapter,'other-user','dev').query('SELECT * FROM cycle_profiles')).rows.length,0);
  refunded=true;assert.equal((await verify()).active,false);
  assert.equal((await paid.query('SELECT * FROM cycle_profiles')).rows.length,0);
  assert.equal((await db.query('SELECT * FROM cycle_day_entries')).rows.length,1); // Expiry/refund locks, never erases saved records.
  const unavailable = await verifyAndSaveAccess({db:adapter,userId:'failed-user',environment:'dev',apiKey:'key',fetchImpl:async()=>({ok:false})});
  assert.equal(unavailable.active,false);
  assert.equal(unavailable.accessKind,'none');
  assert.equal(unavailable.billingVerificationUnavailable,true);
  assert.equal((await db.query("SELECT billing_id FROM users WHERE cognito_sub='failed-user'")).rows[0].billing_id,unavailable.billingId);
  assert.equal((await entitledPool(adapter,'failed-user','dev').query('SELECT * FROM cycle_profiles')).rows.length,0);
  let usedConnections = 0;
  const trackedAdapter = { connect: async () => {
    usedConnections++;
    return {query: db.query.bind(db), release() { usedConnections--; }};
  }};
  const options = {db: trackedAdapter, userId: 'purchase-user', environment: 'dev', apiKey: 'key'};
  let providerStarted, finishOlder;
  const started = new Promise(resolve => { providerStarted = resolve; });
  const olderResult = new Promise(resolve => { finishOlder = resolve; });
  const older = verifyAndSaveAccess({...options, billingVerifier: () => {
    providerStarted(usedConnections);
    return olderResult;
  }});
  const olderRejected = assert.rejects(older, /superseded/);
  assert.equal(await started, 0);
  await verifyAndSaveAccess({...options, billingVerifier: async () => ({active: false, expiresAt: null})});
  finishOlder({active: true, expiresAt: new Date(Date.now() + 60000).toISOString()});
  await olderRejected;
  assert.equal((await db.query('SELECT active FROM subscription_access')).rows[0].active,false);
  for(const route of ['/dev/cycle/sync','/cycle/profile','/cycle/days','/cycle/reset'])assert.equal(isPaidRoute(route),true);
  for(const route of ['/billing/status','/users/me','/support/messages','/health'])assert.equal(isPaidRoute(route),false);
 }finally{await db.close();}
});


test("a real paid subscription retires the 72-hour free window, and sandbox access leaves it available", async () => {
  const { verifyAndSaveAccess } = await import("../server/api/subscription-access.mjs");
  const db = new PGlite();
  try {
    const directory = path.join(__dirname, "../server/api/migrations");
    for (const name of fs.readdirSync(directory).filter(name => name.endsWith(".sql")).sort())
      await db.exec(fs.readFileSync(path.join(directory, name), "utf8"));
    const adapter = { connect: async () => ({ query: db.query.bind(db), release() {} }) };
    const paid = sandbox => ({
      active: true, sandbox, store: "app_store", productId: "crimson_monthly",
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    });
    const verify = (status, environment = "dev") => verifyAndSaveAccess({
      db: adapter, userId: "buyer", email: "buyer@example.test", emailVerified: true,
      environment, apiKey: "fixture-api-key", freeAccessKey: "fixture-free-access-key-of-sufficient-length",
      billingVerifier: async () => status,
    });
    assert.equal((await verify({ active: false })).accessKind, "free");
    await db.query("UPDATE free_access_windows SET started_at=NOW()-INTERVAL '4 days',expires_at=NOW()-INTERVAL '1 day'");
    const expired = await verify({ active: false });
    assert.equal(expired.active, false);
    assert.equal(expired.accessKind, "none");
    assert.equal(expired.billingVerificationUnavailable, undefined);
    const unavailable = await verifyAndSaveAccess({
      db: adapter, userId: "buyer", email: "buyer@example.test", emailVerified: true,
      environment: "dev", freeAccessKey: "fixture-free-access-key-of-sufficient-length",
      billingVerifier: async () => { throw new Error("Provider unavailable"); },
    });
    assert.equal(unavailable.active, false);
    assert.equal(unavailable.accessKind, "none");
    assert.equal(unavailable.billingVerificationUnavailable, true);
    assert.equal(unavailable.billingId, expired.billingId);
    const localTrial = () => verifyAndSaveAccess({
      db: adapter, userId: "buyer", email: "buyer@example.test", emailVerified: true,
      environment: "dev", freeAccessKey: "fixture-free-access-key-of-sufficient-length", freeOnly: true,
      billingVerifier: async () => { throw new Error("Must not call the provider in local mode"); },
    });
    const localExpired = await localTrial();
    assert.equal(localExpired.accessKind, "none");
    assert.equal(localExpired.billingVerificationUnavailable, undefined);
    await db.query("UPDATE free_access_windows SET started_at=NOW(),expires_at=NOW()+INTERVAL '72 hours'");
    assert.equal((await verify(paid(true))).accessKind, "subscription");
    assert.equal((await localTrial()).accessKind, "free");
    assert.equal((await db.query("SELECT access_kind FROM subscription_access")).rows[0].access_kind, "subscription");
    assert.equal((await verify({ active: false })).accessKind, "free");
    const original = (await db.query("SELECT expires_at FROM free_access_windows")).rows[0].expires_at;
    assert.equal((await verify(paid(false))).accessKind, "subscription");
    assert.equal((await verify(paid(false), "stage")).accessKind, "subscription");
    assert.equal((await verify(paid(false), "prod")).freeAccessEndsAt, null);
    assert.equal((await verify(paid(true), "prod")).active, false);
    assert.equal((await verify({ active: false }, "prod")).accessKind, "none");
    const window = (await db.query("SELECT expires_at,paid_started_at FROM free_access_windows")).rows[0];
    assert.ok(window.paid_started_at);
    assert.deepEqual(window.expires_at, original);
  } finally { await db.close(); }
});

