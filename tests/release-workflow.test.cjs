const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const YAML = require('yaml');
test('dev merge cannot trigger an EAS build or submission', () => {
  const mobile = YAML.parse(
    fs.readFileSync('.github/workflows/build-mobile.yml', 'utf8'),
  );
  assert.deepEqual(Object.keys(mobile.on), ['workflow_dispatch']);
  const simulator = YAML.parse(
    fs.readFileSync('.github/workflows/build-ios-simulator.yml', 'utf8'),
  );
  assert.deepEqual(Object.keys(simulator.on), ['workflow_dispatch']);
});


test('API deploy waits for the database workflow without triggering infrastructure', () => {
  const workflow = name => YAML.parse(fs.readFileSync(`.github/workflows/${name}.yml`, 'utf8'));
  const infra = workflow('deploy-infra');
  const api = workflow('deploy-api');
  const database = workflow('database-migrations');
  const reset = workflow('reset-dev-accounts');

  assert.deepEqual(infra.on.push.paths, ['infra/**']);
  assert.ok(api.on.push.paths.includes('server/api/**'));
  assert.equal(api.jobs.database.uses, './.github/workflows/database-migrations.yml');
  assert.deepEqual(api.jobs.deploy.needs, ['package', 'database']);
  assert.ok(Object.hasOwn(database.on, 'workflow_call'));
  assert.deepEqual(Object.keys(reset.on), ['workflow_dispatch']);
  assert.match(reset.jobs.reset.if, /github.ref_name == 'dev'/);
  assert.match(reset.jobs.reset.if, /DELETE ALL DEV USERS/);
});
