const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const YAML = require('yaml');
test('dev merge cannot trigger an EAS build or submission', () => {
  const mobile = YAML.parse(
    fs.readFileSync('.github/workflows/build-mobile.yml', 'utf8'),
  );
  assert.deepEqual(Object.keys(mobile.on), ['workflow_dispatch']);
  const infra=YAML.parse(fs.readFileSync('.github/workflows/deploy-infra.yml','utf8'));
  assert.ok(infra.on.push.paths.includes('server/api/**'));
  assert.ok(infra.on.push.paths.includes('infra/**'));
  assert.ok(!infra.on.push.paths.includes('src/**'));
  const simulator = YAML.parse(
    fs.readFileSync('.github/workflows/build-ios-simulator.yml', 'utf8'),
  );
  assert.deepEqual(Object.keys(simulator.on), ['workflow_dispatch']);
});

test('only dev pushes deploy infrastructure and migrations and EAS runs only validation', () => {
  const workflow = name => YAML.parse(fs.readFileSync(`.github/workflows/${name}.yml`, 'utf8'));
  const infra = workflow('deploy-infra');
  const db = workflow('deploy-db');
  const mobile = workflow('build-mobile');
  assert.deepEqual(infra.on.push.branches, ['dev']);
  assert.deepEqual(db.on.push.branches, ['dev']);
  assert.equal(db.on.workflow_dispatch.inputs.operation.default, 'check');
  assert.deepEqual(db.on.workflow_dispatch.inputs.operation.options, ['check', 'apply']);
  assert.deepEqual(Object.keys(mobile.jobs), ['validate-eas-profile']);
  assert.doesNotMatch(JSON.stringify(mobile.jobs), /eas-cli|EXPO_TOKEN|auto-submit/);
  for (const env of ['stage', 'prod']) {
    const read = file => JSON.parse(fs.readFileSync(`infra/overrides/${env}/${file}.json`, 'utf8')).Parameters;
    assert.equal(read('global').env, env);
    assert.equal(read('cognito-base').UseSesEmail, 'false');
    assert.equal(read('cognito-finalize').LocalWebCallbackUrl, undefined);
    assert.ok(read('cognito-finalize').CallbackUrl);
    assert.ok(read('ses').SenderEmail);
  }
});
