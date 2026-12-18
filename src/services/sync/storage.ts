import {
  AESEncryptionKey,
  AESSealedData,
  aesEncryptAsync,
  aesDecryptAsync,
} from "expo-crypto";
import * as SecureStore from "expo-secure-store";
import * as SQLite from "expo-sqlite";
let database: Promise<SQLite.SQLiteDatabase> | undefined;
const cache = new Map<
  string,
  { revision: string; raw: string; parts: Record<string, string> }
>();
async function db() {
  return (database ??= (async () => {
    const d = await SQLite.openDatabaseAsync("crimson-sync.db");
    await d.execAsync(
      "PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS accounts(id TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE IF NOT EXISTS account_parts(id TEXT NOT NULL,key TEXT NOT NULL,value TEXT NOT NULL,PRIMARY KEY(id,key));",
    );
    return d;
  })().catch((error) => {
    database = undefined;
    throw error;
  }));
}
const keyCache = new Map<
  string,
  Awaited<ReturnType<typeof AESEncryptionKey.generate>>
>();
async function encryptionKey(account: string, create = false) {
  if (keyCache.has(account)) return keyCache.get(account)!;
  const name = "crimson.data-key." + account,
    encoded = await SecureStore.getItemAsync(name);
  if (encoded) {
    const key = await AESEncryptionKey.import(encoded, "hex");
    keyCache.set(account, key);
    return key;
  }
  if (!create)
    throw new Error("Saved data could not be opened on this device.");
  const key = await AESEncryptionKey.generate();
  await SecureStore.setItemAsync(name, await key.encoded("hex"));
  keyCache.set(account, key);
  return key;
}
function partsOf(raw: string) {
  const state = JSON.parse(raw),
    parts: Record<string, string> = {};
  for (const field of ["documents", "drafts", "recovery"]) {
    const map = state[field];
    delete state[field];
    if (map)
      for (const [key, value] of Object.entries(map))
        parts[field + ":" + key] = JSON.stringify(value);
  }
  parts.meta = JSON.stringify(state);
  return parts;
}
function combine(parts: Record<string, string>) {
  const state = JSON.parse(parts.meta);
  for (const [key, value] of Object.entries(parts)) {
    if (key === "meta") continue;
    const i = key.indexOf(":"),
      field = key.slice(0, i);
    state[field] ??= {};
    state[field][key.slice(i + 1)] = JSON.parse(value);
  }
  state.documents ??= {};
  return JSON.stringify(state);
}
export async function readStore(account: string): Promise<string | null> {
  const d = await db(),
    row = await d.getFirstAsync<{ value: string }>(
      "SELECT value FROM accounts WHERE id=?",
      account,
    );
  if (!row) return null;
  if (cache.get(account)?.revision === row.value)
    return cache.get(account)!.raw;
  const key = await encryptionKey(account);
  const decrypt = async (value: string) =>
    new TextDecoder().decode(
      await aesDecryptAsync(AESSealedData.fromCombined(value), key, {
        additionalData: new TextEncoder().encode(account),
      }),
    );
  if (!row.value.startsWith("parts-v1:")) return decrypt(row.value);
  const rows = await d.getAllAsync<{ key: string; value: string }>(
      "SELECT key,value FROM account_parts WHERE id=?",
      account,
    ),
    parts: Record<string, string> = {};
  for (const row of rows) parts[row.key] = await decrypt(row.value);
  const raw = combine(parts);
  cache.set(account, { revision: row.value, raw, parts });
  return raw;
}
export async function writeStore(account: string, raw: string) {
  const d = await db(),
    parts = partsOf(raw),
    previous = cache.get(account)?.parts ?? {},
    key = await encryptionKey(account, true),
    sealed: Record<string, string> = {};
  for (const [name, value] of Object.entries(parts))
    if (previous[name] !== value)
      sealed[name] = await (
        await aesEncryptAsync(new TextEncoder().encode(value), key, {
          additionalData: new TextEncoder().encode(account),
        })
      ).combined("base64");
  const revision = "parts-v1:" + Date.now() + ":" + Math.random();
  await d.withExclusiveTransactionAsync(async (tx) => {
    if (!cache.has(account))
      await tx.runAsync("DELETE FROM account_parts WHERE id=?", account);
    for (const name of Object.keys(previous))
      if (!(name in parts))
        await tx.runAsync(
          "DELETE FROM account_parts WHERE id=? AND key=?",
          account,
          name,
        );
    for (const [name, value] of Object.entries(sealed))
      await tx.runAsync(
        "INSERT INTO account_parts(id,key,value) VALUES(?,?,?) ON CONFLICT(id,key) DO UPDATE SET value=excluded.value",
        account,
        name,
        value,
      );
    await tx.runAsync(
      "INSERT INTO accounts(id,value) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value",
      account,
      revision,
    );
  });
  cache.set(account, { revision, raw, parts });
}
export async function deleteStore(account: string) {
  const d = await db();
  await d.withExclusiveTransactionAsync(async (tx) => {
    await tx.runAsync("DELETE FROM account_parts WHERE id=?", account);
    await tx.runAsync("DELETE FROM accounts WHERE id=?", account);
  });
  cache.delete(account);
  keyCache.delete(account);
  await Promise.all([
    SecureStore.deleteItemAsync("crimson.data-key." + account),
    SecureStore.deleteItemAsync("crimson.journal-key." + account),
  ]);
}
export async function storageLock<T>(
  _account: string,
  run: () => Promise<T>,
): Promise<T> {
  return run();
}
export async function networkLock<T>(
  _account: string,
  run: () => Promise<T>,
): Promise<T> {
  return run();
}
