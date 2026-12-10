const { execFile } = require('node:child_process');
const { join } = require('node:path');

const confirmation = 'DELETE ALL DEV USERS';
const script = join(__dirname, 'reset-dev-accounts.mjs');
let running = false;

function respond(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

async function devResetMiddleware(request, response, next) {
  if (request.url !== '/dev/reset-accounts') return next();
  const host = request.headers.host ?? '';
  const fromLoopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress);
  if (!fromLoopback || !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host) ||
      request.headers.origin !== `http://${host}` ||
      (request.headers['sec-fetch-site'] && request.headers['sec-fetch-site'] !== 'same-origin')) {
    return respond(response, 403, { error: 'Dev reset is available only to the local Expo app.' });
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
  const args = [script, process.env.CRIMSON_DEV_RESET_AWS_ACCOUNT_ID || '--current-account', ...(apply ? ['--apply'] : [])];
  const child = execFile(process.execPath, args, { timeout: 10 * 60 * 1000 }, (error, stdout) => {
    running = false;
    if (error) {
      console.error('Dev account reset failed:', error.message);
      return respond(response, 502, {
        error: error.message.includes('ENOENT')
          ? 'Install the AWS CLI and sign in to your dev AWS account, then retry.'
          : 'The dev reset failed. Check the Expo terminal for the AWS error.',
      });
    }
    respond(response, 200, { output: stdout.trim() });
  });
  child.stdin?.on('error', () => {});
  child.stdin?.end(apply ? confirmation + '\n' : undefined);
}

module.exports = { devResetMiddleware };
