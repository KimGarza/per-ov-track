import {
  AESEncryptionKey,
  AESSealedData,
  aesEncryptAsync,
  aesDecryptAsync,
} from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import * as SQLite from 'expo-sqlite';
let database: Promise<SQLite.SQLiteDatabase> | undefined;
async function db() {
  if (!database)
    database = (async () => {
      const d = await SQLite.openDatabaseAsync('crimson-sync.db');
      await d.execAsync(
        'PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS accounts (id TEXT PRIMARY KEY, value TEXT NOT NULL)',
      );
      return d;
    })().catch(error => { database = undefined; throw error; });
  return database;
}
async function encryptionKey(account: string, create = false) {
  const name = 'crimson.data-key.' + account;
  const encoded = await SecureStore.getItemAsync(name);
  if (encoded) return AESEncryptionKey.import(encoded, 'hex');
  if (!create)
    throw new Error(
      'Saved records cannot be decrypted. Reconnect for recovery; unsynced device records require the original key.',
    );
  const key = await AESEncryptionKey.generate();
  await SecureStore.setItemAsync(name, await key.encoded('hex'));
  return key;
}
export async function readStore(account: string): Promise<string | null> {
  const raw = (
    await (
      await db()
    ).getFirstAsync<{ value: string }>(
      'SELECT value FROM accounts WHERE id=?',
      account,
    )
  )?.value;
  if (!raw) return null;
  const bytes = await aesDecryptAsync(
    AESSealedData.fromCombined(raw),
    await encryptionKey(account),
    { additionalData: new TextEncoder().encode(account) },
  );
  return new TextDecoder().decode(bytes);
}
export async function writeStore(account: string, value: string) {
  const sealed = await aesEncryptAsync(
    new TextEncoder().encode(value),
    await encryptionKey(account, true),
    { additionalData: new TextEncoder().encode(account) },
  );
  await (
    await db()
  ).runAsync(
    'INSERT INTO accounts(id,value) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value',
    account,
    await sealed.combined('base64'),
  );
}
export async function deleteStore(account: string) {
  await (await db()).runAsync('DELETE FROM accounts WHERE id=?', account);
  await SecureStore.deleteItemAsync('crimson.data-key.' + account);
}
export async function storageLock<T>(
  account: string,
  run: () => Promise<T>,
): Promise<T> {
  return run();
}

export async function networkLock<T>(_account: string, run: () => Promise<T>): Promise<T> { return run(); }
