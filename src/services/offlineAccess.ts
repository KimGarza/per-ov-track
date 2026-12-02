import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { randomUUID } from 'expo-crypto';
import { ed25519 } from '@noble/curves/ed25519.js';
import type { AccessStatus } from './subscriptionAccess';
type Proof = { payload: string; signature: string; publicKey: string };
const deviceKey = 'crimson.offline.device';
const key = (sub: string) => 'crimson.offline.' + sub;
let memoryDevice: string | undefined;
export async function deviceId() {
  if (Platform.OS === 'web') return (memoryDevice ??= randomUUID());
  let d = await SecureStore.getItemAsync(deviceKey);
  if (!d) {
    d = randomUUID();
    await SecureStore.setItemAsync(deviceKey, d);
  }
  return d;
}
export async function cacheOffline(sub: string, proof?: Proof) {
  if (Platform.OS === 'web') return;
  if (!proof) {
    await clearOffline(sub);
    return;
  }
  const prior = await SecureStore.getItemAsync(key(sub));
  const old = prior ? JSON.parse(prior) : null;
  // Key changes require a successful authenticated online response, never a local flag.
  await SecureStore.setItemAsync(
    key(sub),
    JSON.stringify({
      proof,
      lastWall: Date.now(),
      maxWall: Math.max(Date.now(), old?.maxWall ?? 0),
    }),
  );
}
export async function clearOffline(sub: string) {
  if (Platform.OS !== 'web') await SecureStore.deleteItemAsync(key(sub));
}
export async function readOffline(sub: string): Promise<AccessStatus | null> {
  if (Platform.OS === 'web') return null;
  try {
    const raw = await SecureStore.getItemAsync(key(sub));
    if (!raw) return null;
    const c = JSON.parse(raw),
      p = c.proof as Proof;
    const bytes = (hex: string) =>
      Uint8Array.from(hex.match(/.{2}/g) ?? [], (b) => parseInt(b, 16));
    if (
      !ed25519.verify(
        bytes(p.signature),
        new TextEncoder().encode(p.payload),
        bytes(p.publicKey),
      )
    )
      return null;
    const data = JSON.parse(p.payload);
    const now = Date.now();
    if (
      data.sub !== sub ||
      data.device !== (await deviceId()) ||
      data.version !== 1 ||
      now < c.maxWall - 60000 ||
      now >= data.expires ||
      data.expires - data.issued > 86400000
    )
      return null;
    await SecureStore.setItemAsync(
      key(sub),
      JSON.stringify({ ...c, maxWall: Math.max(now, c.maxWall) }),
    );
    return {
      ...data.access,
      active: true,
      expiresAt: new Date(data.expires).toISOString(),
      serverNow: new Date(now).toISOString(),
      offlineMode: true,
    };
  } catch {
    return null;
  }
}
