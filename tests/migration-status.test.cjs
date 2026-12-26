const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');

test('migration check on an empty database reports pending SQL without creating a ledger', async () => {
  const { migrationStatus } = await import('../server/api/migrate.mjs');
  const db = new PGlite();
  try {
    const pool = { connect: async () => ({ query: sql => db.query(sql), release() {} }) };
    const result = await migrationStatus(pool);
    assert.ok(result.total > 0);
    assert.equal(result.pending.length, result.total);
    const { rows: [ledger] } = await db.query("SELECT to_regclass('public.schema_migrations') AS present");
    assert.equal(ledger.present, null);
    await db.exec('CREATE TABLE schema_migrations (filename text, checksum text)');
    await db.query('INSERT INTO schema_migrations VALUES ($1, $2)', [result.pending[0], 'mismatch']);
    await assert.rejects(migrationStatus(pool), /does not match the deployed artifact/);
  } finally {
    await db.close();
  }
});
