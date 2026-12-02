const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const YAML = require('yaml');
test('dev merge cannot trigger an EAS build or submission', () => {
  const mobile = YAML.parse(
    fs.readFileSync('.github/workflows/build-mobile.yml', 'utf8'),
  );
  assert.ok(!mobile.on.push.branches.includes('dev'));
  const simulator = YAML.parse(
    fs.readFileSync('.github/workflows/build-ios-simulator.yml', 'utf8'),
  );
  assert.deepEqual(Object.keys(simulator.on), ['workflow_dispatch']);
});
