const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const YAML = require('yaml');

const workflow = name => YAML.parse(fs.readFileSync(`.github/workflows/${name}.yml`, 'utf8'));

test('staging pushes can deploy infrastructure and DB migrations with CI on dev only', () => {
  const files = fs.readdirSync('.github/workflows').filter(name => /\.ya?ml$/.test(name)).sort();
  assert.deepEqual(files, ['deploy-db.yml', 'deploy-infra.yml', 'dev-eas.yml', 'tests.yml']);
  assert.deepEqual(workflow('deploy-db').on.push.branches, ['dev', 'stage']);
  assert.deepEqual(workflow('deploy-db').on.push.paths, ['server/api/migrations/[0-9][0-9][0-9]_*.sql']);
  const deploy = workflow('deploy-infra');
  const billing = deploy.jobs['deploy-infra'].steps.find(step => step.name.startsWith('Verify RevenueCat'));
  assert.equal(deploy.on.workflow_dispatch.inputs.verify_stage_billing.default, false);
  assert.match(billing.if, /github\.event_name == 'workflow_dispatch' && inputs\.verify_stage_billing == true/);
  const infraPush = deploy.on.push;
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
  const email = JSON.parse(fs.readFileSync('infra/overrides/shared/email.json', 'utf8')).Parameters;
  assert.ok(email.SenderEmail);
  assert.match(infra.steps.find(s => s.name.startsWith('Deploy ses')).run, /infra\/overrides\/shared\/email\.json/);
  assert.match(infra.steps.find(s => s.name.startsWith('Deploy cognito-base')).run, /infra\/overrides\/shared\/email\.json/);
  assert.match(read('cognito-finalize'), /crimrhyth\/\$\{env\}\/apple/);
  for (const env of ['stage', 'prod']) {
    const parameters = name => JSON.parse(fs.readFileSync(`infra/overrides/${env}/${name}.json`, 'utf8')).Parameters;
    assert.equal(parameters('global').env, env);
    assert.ok(parameters('cognito-finalize').CallbackUrl);
    assert.equal(parameters('cognito-finalize').LocalWebCallbackUrl, undefined);
    assert.equal(parameters('cognito-base').SenderEmail, undefined);
  }
});

test('EAS maps each store profile to its own environment and queues automated builds for dev only', () => {
  const { build } = JSON.parse(fs.readFileSync('eas.json', 'utf8'));
  for (const [profile, environment, appEnv] of [
    ['store-development', 'development', 'dev'],
    ['store-staging', 'preview', 'stage'],
    ['production', 'production', 'prod'],
  ]) {
    const config = build[profile];
    assert.equal(config.environment, environment);
    assert.equal(config.env?.EXPO_PUBLIC_APP_ENV ?? build[config.extends].env.EXPO_PUBLIC_APP_ENV, appEnv);
  }
});

test('EAS store submission profiles and queue command remain configured', () => {
  const eas = workflow('dev-eas');
  const job = eas.jobs.build;
  const active = job.steps.find(step => step.name === 'Queue store builds and testing submissions');
  const source = fs.readFileSync('.github/workflows/dev-eas.yml', 'utf8');
  const command = active?.run ?? source.match(/^\s*#\s+run: (eas build --platform android .*)$/m)?.[1];
  assert.ok(command, 'The Android queue command must be retained when disabled');
  if (!active) {
    assert.equal(eas.on.push, undefined);
    assert.equal(eas.on.workflow_dispatch, undefined);
    assert.equal(job.if, '${{ false }}');
  }
  assert.match(command, /--profile "\$EAS_PROFILE"/);
  assert.match(command, /--auto-submit-with-profile "\$EAS_PROFILE"/);
  assert.match(command, /--no-wait\b/);
  const { submit } = JSON.parse(fs.readFileSync('eas.json', 'utf8'));
  assert.equal(submit['store-development'].android.track, 'internal');
  assert.equal(submit['store-staging'].android.track, 'alpha');
  assert.equal(submit['store-staging'].android.releaseStatus, 'draft');
});
