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
