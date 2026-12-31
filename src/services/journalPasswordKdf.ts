import { argon2idAsync } from "@noble/hashes/argon2.js";

// Browser implementation and existing vault format: never change these parameters.
export function deriveJournalPasswordKey(password: Uint8Array, salt: Uint8Array, onProgress?: (progress: number) => void) {
  return argon2idAsync(password, salt, {
    m: 65536, t: 3, p: 4, dkLen: 32, version: 0x13, asyncTick: 8,
    ...(onProgress ? { onProgress } : {}),
  });
}
