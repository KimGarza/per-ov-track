# Journal end-to-end encryption design

Journal titles, entries, inline formatting, and custom labels belong in an authenticated encrypted envelope. Encrypt and decrypt on the user's devices. Preserve page identity, date, revision, and ciphertext size limits on the sync server. Treat those outer fields as visible metadata.

## Keys and devices

1. Generate a random journal key locally. Keep the device copy in native secure storage. On web, keep the unwrapped key in memory until the journal locks.
2. Wrap the journal key with a key derived from a high-entropy recovery code. Store the wrapped key, salt, and derivation parameters on the server. Keep the recovery code with the user.
3. A new device unlocks with the recovery code or a transfer authorized by an already unlocked device. Signing in to the app identifies the account and permits fetching ciphertext. It does not unlock the journal.
4. Provide key rotation and device revocation. Explain that a lost recovery code and loss of all unlocked devices can make the journal unrecoverable. Previously downloaded data on a revoked device cannot be recalled.

## Sync and rollout

- Use an audited AEAD implementation with a fresh nonce per encryption and associated data binding the account, entry identity, and schema version.
- Resolve text and formatting conflicts on authorized devices. Preserve multiple encrypted revisions when the server cannot merge.
- Search title and content locally after unlocking. Remove plaintext from diagnostics, support tooling, sync archives, and notification payloads.
- Migrate plaintext entries only after the client verifies a round trip. Track earlier plaintext in backups and retained revisions until they expire or are removed. Gate incompatible older clients before the first encrypted write.
- Verify two-device editing, offline edits, recovery, lost-key handling, deletion, and a server/database inspection demonstrating that new journal text is unavailable. Document web delivery limits and the threat of malicious client updates. Update user-facing privacy statements only after rollout and verification.
