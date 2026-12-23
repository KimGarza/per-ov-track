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
  const environment = process.env.EXPO_PUBLIC_APP_ENV;
  const devApi = /\/dev\/?$/.test(process.env.EXPO_PUBLIC_API_URL?.trim() ?? '');
  const dev = environment === 'dev' || (!environment && devApi);
  if (process.env.NODE_ENV === 'production' || !dev)
    return respond(response, 404, { error: 'Not found' });
  const host = request.headers.host ?? '';
  const fromLoopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(request.socket.remoteAddress);
  if (!fromLoopback || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ||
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
  if (input?.confirmation !== confirmation) {
    return respond(response, 400, { error: 'Type the full dev-only confirmation before deleting accounts.' });
  }
  if (running) return respond(response, 409, { error: 'A dev reset operation is already running.' });
  running = true;
  const args = [script];
  const child = execFile(process.execPath, args, { timeout: 10 * 60 * 1000 }, (error, stdout, stderr) => {
    running = false;
    if (stderr?.trim()) console.error(stderr.trim());
    if (error) {
      const details = stderr || error.message;
      let message = 'The dev reset failed. Check the Expo terminal for the AWS error.';
      if (/ENOENT|Unable to locate credentials|ExpiredToken|profile .* could not be found/i.test(details)) {
        message = 'Install the AWS CLI or sign in with the crimson-console profile, then retry.';
      } else if (/AccessDenied/i.test(details)) {
        message = 'Your AWS profile needs permission to invoke the dev reset Lambda.';
      }
      return respond(response, 502, { error: message });
    }
    respond(response, 200, { output: stdout.trim() });
  });
  child.stdin?.on('error', () => {});
  child.stdin?.end(confirmation + '\n');
}

module.exports = { devResetMiddleware };
