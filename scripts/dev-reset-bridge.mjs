import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const [accountId, appOrigin = 'http://localhost:8081'] = process.argv.slice(2);
const origin = new URL(appOrigin);
if (!/^\d{12}$/.test(accountId ?? '') ||
    !['localhost', '127.0.0.1'].includes(origin.hostname) ||
    origin.protocol !== 'http:' || origin.origin !== appOrigin) {
  throw new Error('Usage: node scripts/dev-reset-bridge.mjs <AWS_ACCOUNT_ID> [http://localhost:8081]');
}

const host = '127.0.0.1:8788';
const confirmation = 'DELETE ALL DEV USERS';
const script = fileURLToPath(new URL('./reset-dev-accounts.mjs', import.meta.url));
let running = false;

function respond(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

const server = createServer(async (request, response) => {
  if (request.headers.host !== host || request.headers.origin !== appOrigin ||
      request.url !== '/dev/reset-accounts') {
    return respond(response, 403, { error: 'This reset is available only from the configured local dev app.' });
  }
  response.setHeader('Access-Control-Allow-Origin', appOrigin);
  response.setHeader('Vary', 'Origin');
  if (request.method === 'OPTIONS') {
    response.writeHead(204, {
      'Access-Control-Allow-Methods': 'POST',
      'Access-Control-Allow-Headers': 'Content-Type, X-Crimson-Dev-Reset',
    });
    return response.end();
  }
  if (request.method !== 'POST' || request.headers['x-crimson-dev-reset'] !== '1' ||
      request.headers['content-type'] !== 'application/json') {
    return respond(response, 403, { error: 'Invalid local reset request.' });
  }
  if (running) return respond(response, 409, { error: 'A dev reset operation is already running.' });
  let input;
  try {
    let body = '';
    for await (const chunk of request) {
      body += chunk;
      if (body.length > 1024) return respond(response, 413, { error: 'Request too large.' });
    }
    input = JSON.parse(body);
  } catch {
    return respond(response, 400, { error: 'Invalid reset request.' });
  }
  const apply = input?.action === 'apply';
  if ((!apply && input?.action !== 'preview') || (apply && input?.confirmation !== confirmation)) {
    return respond(response, 400, { error: 'Type the full dev-only confirmation before deleting accounts.' });
  }
  if (running) return respond(response, 409, { error: 'A dev reset operation is already running.' });
  running = true;
  const args = [script, accountId, ...(apply ? ['--apply'] : [])];
  const child = execFile(process.execPath, args, { timeout: 10 * 60 * 1000 }, (error, stdout) => {
    running = false;
    if (error) {
      console.error('Dev account reset failed:', error.message);
      return respond(response, 502, { error: 'AWS reset command failed. Check the local bridge terminal for details.' });
    }
    respond(response, 200, { output: stdout.trim() });
  });
  child.stdin?.on('error', () => {});
  child.stdin?.end(apply ? confirmation + '\n' : undefined);
});
server.listen(8788, '127.0.0.1', () => {
  console.log(`Dev reset bridge listening at http://${host} for ${appOrigin}. Target: AWS account ${accountId}, dev only.`);
});
