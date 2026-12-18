import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from 'node:crypto';

// This key is wrapped by the service. It is available to authorized clients
// after normal sign-in, so this scheme is not end-to-end encryption.
export function accountJournalKeyService(secret) {
  if (!secret) return null;
  const wrappingKey = Buffer.from(hkdfSync('sha256', secret, '', 'crimson-journal-account-wrap-v1', 32));
  const aad = (account, id) => Buffer.from(JSON.stringify(['crimson-account-journal', 1, account, id]));
  return {
    create(account) {
      const keyId = randomUUID();
      const key = randomBytes(32);
      const nonce = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', wrappingKey, nonce);
      cipher.setAAD(aad(account, keyId));
      const encrypted = Buffer.concat([cipher.update(key), cipher.final()]);
      return {
        vault: { version: 1, keyId, scheme: 'account-v1', wrapped: Buffer.concat([nonce, encrypted, cipher.getAuthTag()]).toString('base64') },
        key: key.toString('hex'),
      };
    },
    open(account, vault) {
      const bytes = Buffer.from(vault.wrapped, 'base64');
      if (vault.scheme !== 'account-v1' || bytes.length !== 60) return null;
      const decipher = createDecipheriv('aes-256-gcm', wrappingKey, bytes.subarray(0, 12));
      decipher.setAAD(aad(account, vault.keyId));
      decipher.setAuthTag(bytes.subarray(44));
      return Buffer.concat([decipher.update(bytes.subarray(12, 44)), decipher.final()]).toString('hex');
    },
  };
}
