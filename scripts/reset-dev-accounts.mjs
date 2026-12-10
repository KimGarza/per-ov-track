import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline/promises';

const [accountTarget, mode] = process.argv.slice(2);
if (!(accountTarget === '--current-account' || /^\d{12}$/.test(accountTarget ?? '')) || (mode && mode !== '--apply')) {
  throw new Error('Usage: node scripts/reset-dev-accounts.mjs <AWS_ACCOUNT_ID|--current-account> [--apply]');
}
const region = 'us-east-1';
let functionArn;
const directory = mkdtempSync(join(tmpdir(), 'crimson-dev-reset-'));

function aws(args) {
  const result = spawnSync('aws', [...args, '--region', region, '--output', 'json'], {
    encoding: 'utf8',
    env: { ...process.env, AWS_PAGER: '' },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(result.stderr.trim() || 'AWS CLI failed');
  return JSON.parse(result.stdout);
}

function invoke(payload) {
  const responsePath = join(directory, 'result.json');
  const result = aws([
    'lambda', 'invoke', '--function-name', functionArn,
    '--cli-binary-format', 'raw-in-base64-out',
    '--payload', JSON.stringify(payload), responsePath,
  ]);
  if (result.FunctionError) throw new Error('Dev API Lambda invocation failed');
  const response = JSON.parse(readFileSync(responsePath, 'utf8'));
  if (response.statusCode !== 200) throw new Error(`Dev API returned ${response.statusCode}`);
  return JSON.parse(response.body);
}

function scan(action, source, confirmation) {
  let cursor;
  let count = 0;
  do {
    const page = invoke({ internalOperation: 'dev-account-reset', action, source, cursor, confirmation });
    count += page.count;
    cursor = page.next;
  } while (cursor);
  return count;
}

try {
  const caller = aws(['sts', 'get-caller-identity']);
  const accountId = accountTarget === '--current-account' ? caller.Account : accountTarget;
  if (!/^\d{12}$/.test(accountId ?? '') || caller.Account !== accountId)
    throw new Error('AWS credentials do not match the requested account');
  functionArn = `arn:aws:lambda:${region}:${accountId}:function:crimrhyth-dev-api-handler`;
  const appCount = scan('preview', 'database');
  const identityCount = scan('preview', 'pool');
  console.log(`AWS account ${accountId} (dev). Dev app users: ${appCount}. Dev Cognito identities: ${identityCount}. Counts can overlap.`);
  if (mode === '--apply') {
    const input = createInterface({ input: process.stdin, output: process.stdout });
    let confirmation;
    try {
      confirmation = await input.question(`Type DELETE ALL DEV USERS to enqueue permanent deletion in AWS account ${accountId}: `);
    } finally {
      input.close();
    }
    if (confirmation !== 'DELETE ALL DEV USERS') throw new Error('Reset canceled');
    const identities = scan('enqueue', 'pool', confirmation);
    const users = scan('enqueue', 'database', confirmation);
    console.log(`Submitted ${identities} Cognito identities and ${users} app users for deletion.`);
    let processed = 0;
    while (processed < identities + users) {
      const result = invoke({ internalOperation: 'deletion-maintenance' });
      if (!result.processed) break;
      processed += result.processed;
    }
    const remainingUsers = scan('preview', 'database');
    const remainingIdentities = scan('preview', 'pool');
    console.log(`Processed ${processed} deletion jobs. Remaining dev app users: ${remainingUsers}. Remaining dev Cognito identities: ${remainingIdentities}.`);
    if (remainingUsers || remainingIdentities) {
      console.log('Reset is still pending. The scheduled worker retries deferred jobs. Re-run the preview to verify completion.');
    }
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
