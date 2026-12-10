const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const { readdirSync, readFileSync } = require('node:fs');
const { join } = require('node:path');

test('restricted API login can use its runtime grants and drop into the paid RLS role', async () => {
  const db = new PGlite();
  try {
    const migrations = join(__dirname, '../server/api/migrations');
    for (const file of readdirSync(migrations).filter(name => name.endsWith('.sql')).sort()) {
      await db.exec(readFileSync(join(migrations, file), 'utf8'));
    }
    await db.exec('SET SESSION AUTHORIZATION crimson_api_runtime');
    await db.query("INSERT INTO users (id,cognito_sub) VALUES (gen_random_uuid(),'runtime-user')");
    assert.equal((await db.query('SELECT * FROM users')).rows.length, 1);
    await db.query("SELECT nextval('subscription_verification_order')");
    await db.query('SELECT * FROM sync_documents');
    await db.query('SELECT * FROM auth_password_reset_cutoffs');
    await db.query("INSERT INTO api_smoke_tests VALUES(gen_random_uuid(),'runtime-user')");
    await assert.rejects(db.query('CREATE TABLE public.denied (id int)'), { code: '42501' });
    await assert.rejects(db.query('ALTER TABLE public.users ADD COLUMN denied int'), { code: '42501' });
    await assert.rejects(db.query('INSERT INTO sync_documents DEFAULT VALUES'), { code: '42501' });
    await db.exec('BEGIN; SET LOCAL ROLE crimson_paid_data');
    assert.equal((await db.query('SELECT current_user')).rows[0].current_user, 'crimson_paid_data');
    await assert.rejects(db.query('SELECT * FROM auth_password_reset_cutoffs'), { code: '42501' });
    await db.exec('ROLLBACK');
  } finally {
    await db.close();
  }
});
