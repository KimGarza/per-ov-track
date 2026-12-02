import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

const archive = resolve(process.argv[2] ?? '');
if (!process.argv[2] || !statSync(archive).isFile()) throw new Error('Pass the Lambda ZIP to validate');
const directory = mkdtempSync(join(tmpdir(), 'crimson-artifact-'));
try {
  const extraction = spawnSync('unzip', ['-q', archive, '-d', directory], { encoding: 'utf8' });
  if (extraction.status !== 0) throw new Error('Unable to extract Lambda artifact');
  // A separate process imports only the extracted ZIP. Source-tree dependencies
  // cannot conceal missing packaged modules, and no AWS/DB request is permitted.
  const check = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { pathToFileURL } from 'node:url';
    import { readFileSync, readdirSync } from 'node:fs';
    globalThis.fetch = () => { throw new Error('Unexpected network request during artifact check'); };
    const { handler } = await import(pathToFileURL(process.cwd() + '/index.mjs'));
    assert.equal(typeof handler, 'function');
    assert.ok(readFileSync('rds-ca.pem','utf8').includes('BEGIN CERTIFICATE'));
    assert.ok(readdirSync('migrations').some(name => /^\\d{3}_.*\\.sql$/.test(name)));
    for (const route of ['/dev/users/me/sync','/dev/billing/status','/dev/support/messages']) {
      const preflight = await handler({rawPath:route,requestContext:{http:{method:'OPTIONS'}}});
      assert.equal(preflight.statusCode,204);
      const request = await handler({rawPath:route,requestContext:{http:{method:'POST'}}});
      assert.equal(request.statusCode,401);
    }
    console.log('Lambda artifact imports and preflight/authentication checks passed.');
  `], { cwd: directory, encoding: 'utf8', timeout: 20000, env: { ...process.env, AWS_REGION: 'us-east-1', AWS_EC2_METADATA_DISABLED: 'true', AWS_ACCESS_KEY_ID: 'artifact-test-only', AWS_SECRET_ACCESS_KEY: 'artifact-test-only' } });
  if (check.status !== 0) throw new Error(`Packaged Lambda failed its startup check:\n${check.stderr || check.stdout || check.error?.message}`);
  process.stdout.write(check.stdout);
} finally { rmSync(directory, { recursive: true, force: true }); }
