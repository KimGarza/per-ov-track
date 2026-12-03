let database: Promise<IDBDatabase> | undefined;
function db() {
  return (database ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('crimson-sync', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('accounts');
    r.onsuccess = () => { r.result.onversionchange = () => { r.result.close(); database = undefined; }; resolve(r.result); };
    r.onerror = () => { database = undefined; reject(r.error); };
    r.onblocked = () => { database = undefined; reject(new Error('Close older app tabs to finish opening saved records.')); };
  }));
}
export async function readStore(account: string): Promise<string | null> {
  const d = await db();
  return new Promise((resolve, reject) => {
    const r = d.transaction('accounts').objectStore('accounts').get(account);
    r.onsuccess = () => resolve(r.result ?? null);
    r.onerror = () => reject(r.error);
  });
}
export async function writeStore(account: string, value: string) {
  const d = await db();
  return new Promise<void>((resolve, reject) => {
    const t = d.transaction('accounts', 'readwrite');
    t.objectStore('accounts').put(value, account);
    t.oncomplete = () => resolve();
    t.onabort = () => reject(t.error);
    t.onerror = () => reject(t.error);
  });
}
export async function deleteStore(account: string) {
  const d = await db();
  return new Promise<void>((resolve, reject) => {
    const t = d.transaction('accounts', 'readwrite');
    t.objectStore('accounts').delete(account);
    t.oncomplete = () => resolve();
    t.onabort = () => reject(t.error);
  });
}
export async function storageLock<T>(
  account: string,
  run: () => Promise<T>,
): Promise<T> {
  if (!navigator.locks)
    throw new Error(
      'This browser cannot safely coordinate offline storage. Use a supported browser.',
    );
  return navigator.locks.request('crimson-sync:' + account, run);
}

export async function networkLock<T>(account: string, run: () => Promise<T>): Promise<T> {
  if (!navigator.locks) throw new Error('This browser cannot coordinate saved records safely. Use a supported browser.');
  return navigator.locks.request('crimson-network:' + account, run);
}
