import {
  createHash,
  createPrivateKey,
  createPublicKey,
  sign,
} from 'node:crypto';
// A distinct signing key is deterministically derived from the retained high-entropy secret.
export function issueOfflineAccess(access, sub, device, secret) {
  if (
    !access.active ||
    access.termsAccepted === false ||
    (access.accessKind === 'free' && !access.planPromptSeen) ||
    !secret ||
    typeof device !== 'string' ||
    !/^[a-zA-Z0-9-]{16,80}$/.test(device)
  )
    return {};
  const seed = createHash('sha256')
    .update('crimson-offline-signing-v1:' + secret)
    .digest();
  const privateKey = createPrivateKey({
    key: Buffer.concat([
      Buffer.from('302e020100300506032b657004220420', 'hex'),
      seed,
    ]),
    format: 'der',
    type: 'pkcs8',
  });
  const publicKey = createPublicKey(privateKey)
    .export({ format: 'der', type: 'spki' })
    .subarray(-32)
    .toString('hex');
  const now = Date.parse(access.serverNow),
    expires = Math.min(Date.parse(access.expiresAt), now + 24 * 60 * 60 * 1000);
  const payload = JSON.stringify({
    version: 1,
    sub,
    device,
    issued: now,
    expires,
    access,
  });
  return {
    offline: {
      payload,
      signature: sign(null, Buffer.from(payload), privateKey).toString('hex'),
      publicKey,
    },
  };
}
