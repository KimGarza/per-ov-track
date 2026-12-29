import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const confirmation = 'DELETE ALL DEV USERS';
if (readFileSync(0, 'utf8').trim() !== confirmation) throw new Error('Dev reset confirmation is required');

const accountId = '731584304996';
const region = 'us-east-1';
const profile = process.env.AWS_PROFILE || 'crimson-console';
const functionArn = `arn:aws:lambda:${region}:${accountId}:function:crimrhyth-dev-api-handler`;

function aws(args) {
  return JSON.parse(execFileSync('aws', [...args, '--profile', profile, '--region', region, '--output', 'json', '--no-cli-pager'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  }));
}

if (aws(['sts', 'get-caller-identity']).Account !== accountId)
  throw new Error('AWS profile must resolve to the Crimson Rhythm AWS account');

const directory = mkdtempSync(join(tmpdir(), 'crimson-dev-reset-'));
const responsePath = join(directory, 'response.json');

function invoke(payload) {
  const metadata = aws([
    'lambda', 'invoke', '--function-name', functionArn, '--cli-binary-format', 'raw-in-base64-out',
    '--payload', JSON.stringify({ internalOperation: 'dev-account-reset', ...payload }), responsePath,
  ]);
  if (metadata.StatusCode !== 200 || metadata.FunctionError) throw new Error('Dev API Lambda invocation failed');
  const response = JSON.parse(readFileSync(responsePath, 'utf8'));
  if (response.statusCode !== 200) throw new Error(`Dev API reset returned HTTP ${response.statusCode}`);
  return JSON.parse(response.body);
}

function scan(source, linkedSubjects) {
  const subjects = new Set();
  let cursor;
  do {
    const page = invoke({ action: 'scan', source, cursor });
    for (const subject of page.subjects) subjects.add(subject);
    if (linkedSubjects) for (const subject of page.linkedSubjects) linkedSubjects.add(subject);
    cursor = page.next;
  } while (cursor);
  return subjects;
}

const deleted = new Set();
const failures = new Set();

function resetSubject(subject) {
  try {
    const result = invoke({ action: 'delete', sub: subject, confirmation });
    if (result.protectedTesterPreserved === true) return;
    if (result.deleted !== true) throw new Error('Dev API did not confirm deletion');
    deleted.add(subject);
    failures.delete(subject);
  } catch (error) {
    failures.add(subject);
    console.error('Dev account deletion failed:', error.message);
  }
}

try {
  // App-backed accounts include any linked Cognito profiles. Once processed,
  // the second pass picks up orphaned profiles and incomplete Cognito signups.
  const linkedSubjects = new Set();
  const database = scan('database', linkedSubjects);
  for (const subject of database) resetSubject(subject);
  for (const subject of scan('pool')) {
    if (!database.has(subject) && !linkedSubjects.has(subject)) resetSubject(subject);
  }

  let remainingDatabase = scan('database');
  let remainingPool = scan('pool');
  for (let attempt = 0; attempt < 3 && (remainingDatabase.size || remainingPool.size); attempt++) {
    await delay(1000);
    remainingDatabase = scan('database');
    remainingPool = scan('pool');
  }

  const remaining = new Set([...remainingDatabase, ...remainingPool, ...failures]);
  const count = [...deleted].filter(subject => !remaining.has(subject)).length;
  if (!remaining.size) {
    if (invoke({ action: 'finish', confirmation }).reset !== true)
      throw new Error('Dev trial history reset was not confirmed');
  }
  const summary = `${count} ${count === 1 ? 'user' : 'users'} deleted.`;
  console.log(remaining.size
    ? `${summary} Remaining: ${remainingDatabase.size} database users, ${remainingPool.size} Cognito profiles. ${failures.size} deletion attempts failed. Retry to finish cleanup.`
    : summary);
} finally {
  rmSync(directory, { recursive: true, force: true });
}
