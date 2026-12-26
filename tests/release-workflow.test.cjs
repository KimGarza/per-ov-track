const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const YAML = require('yaml');

const workflow = name => YAML.parse(fs.readFileSync(`.github/workflows/${name}.yml`, 'utf8'));

test('staging pushes can deploy infrastructure and DB migrations while tests stay on dev', () => {
  const files = fs.readdirSync('.github/workflows').filter(name => /\.ya?ml$/.test(name)).sort();
  assert.deepEqual(files, ['deploy-db.yml', 'deploy-infra.yml', 'tests.yml']);
  assert.deepEqual(workflow('tests').on.push.branches, ['dev']);
  assert.deepEqual(workflow('deploy-db').on.push.branches, ['dev', 'stage']);
  assert.deepEqual(workflow('deploy-db').on.push.paths, ['server/api/migrations/[0-9][0-9][0-9]_*.sql']);
  assert.deepEqual(workflow('tests').on.pull_request.branches, ['dev']);
  const infraPush = workflow('deploy-infra').on.push;
  assert.deepEqual(infraPush.branches, ['dev', 'stage']);
  assert.ok(infraPush.paths.includes('.github/workflows/deploy-infra.yml'));
  assert.ok(infraPush.paths.includes('server/api/**'));
  assert.ok(!workflow('deploy-infra').on.push.paths.includes('src/**'));
  assert.equal(workflow('deploy-db').on.workflow_dispatch.inputs.operation.default, 'check');
  assert.deepEqual(workflow('deploy-db').on.workflow_dispatch.inputs.operation.options, ['check', 'apply']);
});

test('stage owns shared secret shells while dev and nondev keep separate database credentials', () => {
  const read = name => fs.readFileSync(`infra/templates/${name}.yml`, 'utf8');
  const shared = read('shared-provider-secrets');
  const infra = workflow('deploy-infra').jobs['deploy-infra'];
  const step = infra.steps.find(step => step.name === 'Create the shared provider secret shells in staging');
  assert.equal(step.if, "matrix.environment == 'stage'");
  for (const name of ['google', 'apple', 'revenuecat'])
    assert.match(shared, new RegExp(`Name: crimrhyth/shared/${name}`));
  assert.doesNotMatch(shared, /SecretString:/);
  assert.doesNotMatch(read('nondev-secrets'), /GoogleLoginSecret|AppleLoginSecret/);
  assert.match(read('nondev-secrets'), /GenerateSecretString:/);
  assert.match(read('nondev-cognito-finalize'), /crimrhyth\/shared\/apple/);
  assert.match(read('cognito-finalize'), /crimrhyth\/\$\{env\}\/apple/);
  for (const env of ['stage', 'prod']) {
    const parameters = name => JSON.parse(fs.readFileSync(`infra/overrides/${env}/${name}.json`, 'utf8')).Parameters;
    assert.equal(parameters('global').env, env);
    assert.ok(parameters('cognito-finalize').CallbackUrl);
    assert.equal(parameters('cognito-finalize').LocalWebCallbackUrl, undefined);
    assert.ok(parameters('ses').SenderEmail);
  }
});
