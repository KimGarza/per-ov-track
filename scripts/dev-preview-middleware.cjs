const loopback = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

async function devPreviewMiddleware(request, response, next) {
  if (request.url !== '/dev/billing-preview') return next();
  const send = (status, body) => {
    response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    response.end(JSON.stringify(body));
  };
  const host = request.headers.host ?? '';
  const authorization = request.headers.authorization;
  const api = process.env.EXPO_PUBLIC_API_URL?.trim().replace(/\/+$/, '');
  const environment = process.env.EXPO_PUBLIC_APP_ENV;
  if (process.env.NODE_ENV === 'production' ||
      (environment && environment !== 'dev') || !api || !/^https:\/\/[^/?#]+\/dev$/.test(api) ||
      !loopback.has(request.socket.remoteAddress) || !/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(host) ||
      request.headers.origin !== 'http://' + host ||
      (request.headers['sec-fetch-site'] && request.headers['sec-fetch-site'] !== 'same-origin') ||
      request.method !== 'POST' || !authorization?.startsWith('Bearer '))
    return send(403, { error: 'Local developer authorization required' });
  const secret = process.env.DEV_PREVIEW_BRIDGE_SECRET;
  if (!secret) return send(503, { error: 'Local preview authorization is not configured' });
  try {
    let body = '';
    for await (const chunk of request) {
      body += chunk;
      if (body.length > 512) return send(413, { error: 'Preview request too large' });
    }
    const { signDevPreview } = await import('../server/api/dev-preview-proof.mjs');
    const upstream = await fetch(api + '/billing/dev-preview', {
      method: 'POST',
      headers: { authorization, 'content-type': 'application/json',
        'x-crimson-dev-preview': signDevPreview(secret, authorization, body) },
      body, redirect: 'error', signal: AbortSignal.timeout(8000),
    });
    return send(upstream.status, await upstream.json());
  } catch {
    return send(503, { error: 'Preview unavailable' });
  }
}

module.exports = { devPreviewMiddleware };
