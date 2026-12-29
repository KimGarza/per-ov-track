const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

test('scheduled maintenance preserves completed account deletion tracking', async () => {
  const queries = [];
  const db = {
    async query(sql) {
      queries.push(sql.replace(/\s+/g, ' ').trim());
      return { rows: [] };
    },
  };
  const deletion = await import('../server/api/account-deletion.mjs');
  const recovery = await import('../server/api/password-recovery.mjs');
  const services = {
    './notification-delivery.mjs': { notificationDelivery: () => ({ enabled: false }) },
    './account-deletion.mjs': deletion,
    './password-recovery.mjs': recovery,
    './support.mjs': { deliverSupport: async () => ({ delivered: 0 }) },
    './support-admin.mjs': await import('../server/api/support-admin.mjs'),
    './sync-retention.mjs': { compactSync: async () => {} },
    'node:fs': { readFileSync: () => 'test certificate' },
    'node:crypto': require('node:crypto'),
    pg: { Pool: function () { return db; } },
    '@aws-sdk/client-secrets-manager': {
      SecretsManagerClient: class {
        async send() { return { SecretString: '{}' }; }
      },
      GetSecretValueCommand: class {},
    },
    '@aws-sdk/client-sesv2': { SESv2Client: class {} },
    '@aws-sdk/client-cognito-identity-provider': { CognitoIdentityProviderClient: class {} },
  };
  const unused = new Set([
    './journal-account-key.mjs', './billing.mjs', './dev-subscription-preview.mjs', '@aws-sdk/client-lambda', './accounts.mjs', './reset-range.mjs', './subscription-access.mjs',
    './account-notifications.mjs', './account-profile.mjs', './signup-flags.mjs', './terms.mjs', './account-security-routes.mjs', './account-deletion-verification.mjs', './offline-access.mjs', './unified-sync.mjs', './cycle-sync.mjs', './account-export.mjs', './legacy-cycle-write.mjs',
  ]);
  const exports = {};
  const file = join(__dirname, '../server/api/index.mjs');
  const source = readFileSync(file, 'utf8').replace('import.meta.url', 'moduleUrl');
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true },
  });
  vm.runInNewContext(outputText, {
    exports, URL, moduleUrl: 'file:///test/index.mjs', process: { env: {} },
    require(name) {
      if (Object.hasOwn(services, name)) return services[name];
      if (unused.has(name)) return {};
      throw Error(`Unexpected module ${name}`);
    },
  });

  const support = await exports.handler({ internalOperation: 'support-maintenance' });
  assert.equal(support.statusCode, 200);
  const cleanupTables = queries.map(sql => sql.match(/^DELETE FROM (\w+)/i)?.[1]).filter(Boolean);
  assert.deepEqual(cleanupTables.sort(), [
    'account_deletion_verification', 'auth_password_reset_cutoffs', 'auth_password_resets', 'auth_recovery_limits', 'auth_session_revocations',
  ]);
  assert.ok(queries.every(sql => !/\baccount_deletions\b/i.test(sql)));

  queries.length = 0;
  const deletionJob = await exports.handler({ internalOperation: 'deletion-maintenance' });
  assert.deepEqual(JSON.parse(deletionJob.body), { processed: 0 });
  assert.equal(queries.length, 1);
  assert.match(queries[0], /^UPDATE account_deletions SET retry_at=/);
  assert.match(queries[0], /WHERE completed_at IS NULL AND retry_at<=NOW\(\)/);
});
