import { createHmac, timingSafeEqual } from 'node:crypto';

export function signDevPreview(secret, authorization, body, now = Date.now()) {
  const timestamp = String(now);
  const signature = createHmac('sha256', secret)
    .update(JSON.stringify([timestamp, authorization, body]))
    .digest('hex');
  return timestamp + '.' + signature;
}

export function allowsDevPreviewWrite(event, groups, secret, now = Date.now()) {
  const groupList = Array.isArray(groups) ? groups : String(groups ?? '').replace(/[\[\]"]/g, '').split(/[\s,]+/);
  if (groupList.includes('crimson-dev-billing-testers')) return true;
  const proof = event.headers?.['x-crimson-dev-preview'];
  const authorization = event.headers?.authorization;
  if (!secret || !authorization || typeof proof !== 'string' || !/^\d{13}\.[a-f0-9]{64}$/.test(proof)) return false;
  const timestamp = Number(proof.split('.')[0]);
  if (timestamp > now || now - timestamp > 30_000) return false;
  return timingSafeEqual(Buffer.from(proof), Buffer.from(signDevPreview(secret, authorization, event.body, timestamp)));
}
