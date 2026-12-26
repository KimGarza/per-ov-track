import { createHash, createHmac, pbkdf2Sync, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager';
import pg from 'pg';
import { applyMigrations, migrationManifest, migrationStatus } from './migrate.mjs';

const secrets = new SecretsManagerClient({});
async function readCredential(secretId) {
  const result = await secrets.send(new GetSecretValueCommand({ SecretId: secretId }));
  return JSON.parse(result.SecretString);
}

function passwordVerifier(password) {
  const salt = randomBytes(16);
  const iterations = 4096;
  const salted = pbkdf2Sync(password, salt, iterations, 32, 'sha256');
  const clientKey = createHmac('sha256', salted).update('Client Key').digest();
  const storedKey = createHash('sha256').update(clientKey).digest('base64');
  const serverKey = createHmac('sha256', salted).update('Server Key').digest('base64');
  return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${storedKey}:${serverKey}`;
}

export async function handler(event) {
  const checkOnly = event?.internalOperation === 'migration-status';
  if ((!checkOnly && event?.internalOperation !== 'migrate') || event.requestContext) {
    return { statusCode: 403, body: JSON.stringify({ error: 'Migration invocation required' }) };
  }

  if (event.expectedManifest !== undefined && event.expectedManifest !== migrationManifest()) {
    return { statusCode: 409, body: JSON.stringify({ error: 'Migration artifact differs from the selected commit. Deploy infrastructure for that branch first.' }) };
  }

  let adminPool;
  let runtimePool;
  let step = 'read database credentials';
  try {
    const [admin, runtime] = await Promise.all([
      readCredential(process.env.DB_SECRET_ARN),
      checkOnly ? undefined : readCredential(process.env.DB_RUNTIME_SECRET_ARN),
    ]);
    if (!checkOnly && (runtime.username !== 'crimson_api_runtime' ||
        !/^[a-zA-Z0-9]{40}$/.test(runtime.password ?? ''))) {
      throw new Error('Invalid runtime credential');
    }
    const connection = {
      host: process.env.DB_HOST,
      database: process.env.DB_NAME,
      ssl: {
        ca: readFileSync(new URL('./rds-ca.pem', import.meta.url), 'utf8'),
        rejectUnauthorized: true,
      },
      max: 1,
      connectionTimeoutMillis: 5000,
    };

    adminPool = new pg.Pool({ ...connection, user: admin.username, password: admin.password });
    if (checkOnly) {
      step = 'check migration status';
      return { statusCode: 200, body: JSON.stringify(await migrationStatus(adminPool)) };
    }
    step = 'apply migrations';
    const migrations = await applyMigrations(adminPool);
    step = 'configure runtime database login';
    // Supply a SCRAM verifier so PostgreSQL never receives a plaintext password in SQL.
    await adminPool.query(`ALTER ROLE crimson_api_runtime LOGIN PASSWORD '${passwordVerifier(runtime.password)}'`);

    step = 'verify runtime database permissions';
    runtimePool = new pg.Pool({ ...connection, user: runtime.username, password: runtime.password });
    const { rows: [permissions] } = await runtimePool.query(`
      SELECT current_user AS username,
        has_schema_privilege(current_user, 'public', 'CREATE') AS can_create,
        has_table_privilege(current_user, 'public.users', 'SELECT') AS can_read_users,
        pg_has_role(current_user, 'crimson_paid_data', 'MEMBER') AS can_use_paid_role,
        pg_has_role(current_user, 'crimson_paid_data', 'USAGE') AS inherits_paid_role
    `);
    if (permissions.username !== runtime.username || permissions.can_create ||
        !permissions.can_read_users || !permissions.can_use_paid_role || permissions.inherits_paid_role) {
      throw new Error('Unexpected runtime database permissions');
    }
    return { statusCode: 200, body: JSON.stringify(migrations) };
  } catch (error) {
    console.error('Schema migration or runtime credential check failed', {
      step,
      name: error.name,
      code: error.code,
      migration: error.migrationFilename,
      schema: error.schema,
      table: error.table,
      constraint: error.constraint,
    });
    return { statusCode: 503, body: JSON.stringify({ error: 'Database preparation failed' }) };
  } finally {
    await Promise.all([adminPool?.end(), runtimePool?.end()]);
  }
}
