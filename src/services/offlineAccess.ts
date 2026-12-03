import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { randomUUID } from 'expo-crypto';
import { ed25519 } from '@noble/curves/ed25519.js';
import type { AccessStatus } from './subscriptionAccess';
type Proof = { payload: string; signature: string; publicKey: string };
const deviceKey = 'crimson.offline.device';
const key = (sub: string) => 'crimson.offline.' + sub;
let memoryDevice: string | undefined;
let deviceTask: Promise<string> | undefined;
const writes = new Map<string, Promise<unknown>>();
function serialize<T>(sub: string, action: () => Promise<T>): Promise<T> {
  const next = (writes.get(sub) ?? Promise.resolve()).then(action, action);
  writes.set(sub, next.catch(() => {}));
  return next;
}
export async function deviceId(): Promise<string> {
  if (memoryDevice) return memoryDevice;
  if (Platform.OS === 'web') return (memoryDevice = randomUUID());
  if (deviceTask) return deviceTask;
  deviceTask = (async () => {
    let d = await SecureStore.getItemAsync(deviceKey);
    if (!d) { d = randomUUID(); await SecureStore.setItemAsync(deviceKey, d); }
    return (memoryDevice = d);
  })().finally(() => { deviceTask = undefined; });
  return deviceTask;
}
export function cacheOffline(sub: string, proof?: Proof, active: () => boolean = () => true) {
  return serialize(sub, async () => {
  if (!active()) return;
  if (Platform.OS === 'web') return;
  if (!proof) {
    await SecureStore.deleteItemAsync(key(sub));
    return;
  }
  const prior = await SecureStore.getItemAsync(key(sub));
  let old: { maxWall?: number } | null = null;
  try { old = prior ? JSON.parse(prior) : null; } catch { /* A verified response replaces corrupt cache metadata. */ }
  // Key changes require a successful authenticated online response, never a local flag.
  await SecureStore.setItemAsync(
    key(sub),
    JSON.stringify({
      proof,
      lastWall: Date.now(),
      maxWall: Math.max(Date.now(), old?.maxWall ?? 0),
    }),
  );
  if (!active()) await SecureStore.deleteItemAsync(key(sub));
  });
}
export async function clearOffline(sub: string) {
  if (Platform.OS !== 'web') await serialize(sub, () => SecureStore.deleteItemAsync(key(sub)));
}
export function readOffline(sub: string): Promise<AccessStatus | null> {
  return serialize(sub, async () => {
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
  });
}
