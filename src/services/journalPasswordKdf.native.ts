// Android/iOS use the reference native Argon2 implementation off the JS thread.
// Preserve the exact existing vault format and never downgrade the KDF.
export async function deriveJournalPasswordKey(password: Uint8Array, salt: Uint8Array, _onProgress?: (progress: number) => void) {
  const { hashRaw, Argon2Type, ARGON2_VERSION_13 } = await import("@sonnetstationsolutions/expo-argon2");
  const bytes = await hashRaw({
    password, salt, memory: 65536, iterations: 3, parallelism: 4,
    hashLength: 32, type: Argon2Type.Argon2id, version: ARGON2_VERSION_13,
  });
  if (bytes.length !== 32) { bytes.fill(0); throw new Error("Invalid journal derived key length"); }
  return bytes;
}
