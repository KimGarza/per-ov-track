import { readdirSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const directory = fileURLToPath(new URL('./migrations/', import.meta.url));

function migrationFiles() {
  const files = readdirSync(directory).filter(name => /^\d{3}_[a-z0-9_]+\.sql$/.test(name)).sort();
  if (!files.length) throw new Error('No numbered SQL migration files found in Lambda package');
  return files;
}

function readMigration(filename) {
  const sql = readFileSync(join(directory, filename), 'utf8');
  return { sql, checksum: createHash('sha256').update(sql).digest('hex') };
}

export function migrationManifest() {
  const entries = migrationFiles().map(file => `${readMigration(file).checksum}  ${file}\n`);
  return createHash('sha256').update(entries.join('')).digest('hex');
}

export async function migrationStatus(pool) {
  const files = migrationFiles();
  const client = await pool.connect();
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    const { rows: [ledger] } = await client.query("SELECT to_regclass('public.schema_migrations') AS present");
    const { rows } = ledger.present ? await client.query('SELECT filename, checksum FROM public.schema_migrations') : { rows: [] };
    const recorded = new Map(rows.map(row => [row.filename, row.checksum]));
    for (const [filename, checksum] of recorded) {
      if (!files.includes(filename) || readMigration(filename).checksum !== checksum)
        throw new Error(`Database migration does not match the deployed artifact: ${filename}`);
    }
    await client.query('COMMIT');
    return { pending: files.filter(file => !recorded.has(file)), total: files.length };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

// Invoked exclusively by IAM-authorized direct Lambda invocation, never by API Gateway.
export async function applyMigrations(pool) {
  const client = await pool.connect();
  const applied = [];
  let migrationFilename;
  try {
    await client.query('SELECT pg_advisory_lock(76421083)');
    await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY, checksum TEXT NOT NULL,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )`);
    const files = migrationFiles();
    for (const filename of files) {
      migrationFilename = filename;
      const { sql, checksum } = readMigration(filename);
      const { rows } = await client.query('SELECT checksum FROM schema_migrations WHERE filename = $1', [filename]);
      if (rows.length) {
        if (rows[0].checksum !== checksum) throw new Error(`Previously applied migration changed: ${filename}`);
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations (filename, checksum) VALUES ($1, $2)', [filename, checksum]);
        await client.query('COMMIT');
        applied.push(filename);
      } catch (error) { await client.query('ROLLBACK'); throw error; }
    }
    return { applied, total: files.length };
  } catch (error) {
    error.migrationFilename = migrationFilename;
    throw error;
  } finally {
    try { await client.query('SELECT pg_advisory_unlock(76421083)'); } finally { client.release(); }
  }
}
