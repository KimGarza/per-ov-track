import { randomUUID } from 'expo-crypto';
import { readStore, writeStore, storageLock, deleteStore } from './storage';
import { developmentBrowserHeaders } from '../developmentAccess';
export type Value = Record<string, unknown> | null;
export type Document = { value: Value; revision: number };
export type Operation = {
  id: string;
  version: 1;
  key: string;
  value: Value;
  base: Value;
  baseRevision: number;
  generation: number;
  device: string;
  createdAt: string;
};
export type Conflict = {
  operation: Operation;
  remote: Document;
  reason: string;
};
export type Store = {
  version: 1;
  device: string;
  cursor: number;
  generation: number;
  documents: Record<string, Document>;
  pending: Operation[];
  conflicts: Record<string, Conflict>;
  lastSync?: string;
  snapshot?: {
    documents: Record<string, Document>;
    after: string;
    boundary?: number;
  };
  reset?: {
    id: string;
    version: 1;
    action: 'reset';
    range: unknown;
    generation: number;
    baseRevision: number;
  };
};
const empty = (): Store => ({
  version: 1,
  device: randomUUID(),
  cursor: 0,
  generation: 0,
  documents: {},
  pending: [],
  conflicts: {},
});
const retired = new Set<string>();
const lanes = new Map<string, Promise<unknown>>();
const listeners = new Map<string, Set<() => void>>();
export function subscribe(account: string, listener: () => void) {
  const set = listeners.get(account) ?? new Set();
  set.add(listener);
  listeners.set(account, set);
  return () => {
    set.delete(listener);
  };
}
function emit(account: string) {
  listeners.get(account)?.forEach((fn) => fn());
}
export function serial<T>(account: string, run: () => Promise<T>): Promise<T> {
  const p = (lanes.get(account) ?? Promise.resolve())
    .catch(() => {})
    .then(() => storageLock(account, run));
  lanes.set(
    account,
    p.catch(() => {}),
  );
  return p;
}
async function read(account: string): Promise<Store> {
  const raw = await readStore(account);
  if (!raw) return empty();
  const s = JSON.parse(raw);
  if (s.version !== 1) throw new Error('Update the app to read saved records.');
  return s;
}
export function load(account: string) {
  return serial(account, () => read(account));
}
async function save(account: string, s: Store) {
  if (retired.has(account)) throw new Error('This account has been deleted.');
  await writeStore(account, JSON.stringify(s));
  emit(account);
}
export function visible(s: Store, key: string): Value {
  const conflict = s.conflicts[key];
  if (conflict) return conflict.operation.value;
  const pending = s.pending.filter((p) => p.key === key).at(-1);
  return pending ? pending.value : (s.documents[key]?.value ?? null);
}
function enqueue(s: Store, key: string, value: Value) {
  const existing = s.pending.find((p) => p.key === key);
  const base = existing
    ? { value: existing.base, revision: existing.baseRevision }
    : (s.documents[key] ?? { value: null, revision: 0 });
  s.pending = s.pending.filter((p) => p.key !== key);
  // Never modify a sent operation's identity/payload: callers serialize network and edits.
  s.pending.push({
    id: randomUUID(),
    version: 1,
    key,
    value,
    base: base.value,
    baseRevision: base.revision,
    generation: s.generation,
    device: s.device,
    createdAt: new Date().toISOString(),
  });
  delete s.conflicts[key];
}
export type Updates =
  Record<string, Value> | ((s: Store) => Record<string, Value>);
export function edit(account: string, updates: Updates) {
  return serial(account, async () => {
    const s = await read(account);
    if (s.reset)
      throw new Error('Finish the pending data reset before editing.');
    for (const [key, value] of Object.entries(
      typeof updates === 'function' ? updates(s) : updates,
    )) {
      if (s.conflicts[key])
        throw new Error(
          'Resolve this item’s conflicting changes before editing it.',
        );
      enqueue(s, key, value);
    }
    await save(account, s);
    return s;
  });
}
export function migrate(account: string, updates: Record<string, Value>) {
  return serial(account, async () => {
    const existing = await readStore(account);
    if (existing) return JSON.parse(existing) as Store;
    const s = empty();
    for (const [k, v] of Object.entries(updates)) enqueue(s, k, v);
    await save(account, s);
    return s;
  });
}
export function resolveConflict(
  account: string,
  key: string,
  choice: 'local' | 'remote',
) {
  return serial(account, async () => {
    const s = await read(account),
      c = s.conflicts[key];
    if (!c) return;
    s.documents[key] = c.remote;
    delete s.conflicts[key];
    if (choice === 'local') enqueue(s, key, c.operation.value);
    await save(account, s);
  });
}
export function removeAccountStore(account: string) {
  retired.add(account);
  return serial(account, async () => {
    await deleteStore(account);
    emit(account);
  });
}
export class SyncError extends Error {
  constructor(
    public status: number | null,
    message: string,
  ) {
    super(message);
  }
}
export async function request(
  base: string,
  token: string,
  path: string,
  body?: unknown,
) {
  const abort = new AbortController(),
    timer = setTimeout(() => abort.abort(), 10000);
  try {
    const r = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      signal: abort.signal,
      headers: {
        ...developmentBrowserHeaders(),
        Authorization: 'Bearer ' + token,
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await r.json();
    if (!r.ok && r.status !== 409 && r.status !== 410)
      throw new SyncError(r.status, data.error ?? 'Sync unavailable');
    return { status: r.status, body: data };
  } catch (e) {
    if (e instanceof SyncError) throw e;
    throw new SyncError(
      null,
      'Changes are saved on this device. Connection unavailable.',
    );
  } finally {
    clearTimeout(timer);
  }
}
export function synchronize(
  account: string,
  base: string,
  token: string,
  active: () => boolean = () => true,
) {
  return serial(account, async () => {
    const s = await read(account);
    const check = () => {
      if (!active()) throw new SyncError(null, 'Account changed');
    };
    const recoverSnapshot = async () => {
      s.snapshot ??= { documents: {}, after: '' };
      for (let page = 0; page < 10000; page++) {
        check();
        const stage = s.snapshot;
        const r = await request(
          base,
          token,
          `/sync?snapshot=1&after=${encodeURIComponent(stage.after)}${stage.boundary === undefined ? '' : '&boundary=' + stage.boundary}`,
        );
        check();
        for (const doc of r.body.documents)
          stage.documents[doc.key] = {
            value: doc.value,
            revision: doc.revision,
          };
        stage.after = r.body.after;
        stage.boundary = r.body.boundary;
        if (!r.body.more) {
          s.documents = stage.documents;
          s.cursor = stage.boundary!;
          delete s.snapshot;
          await save(account, s);
          return;
        }
        await save(account, s);
      }
      throw new Error('Snapshot too large. Please contact support.');
    };
    const pull = async () => {
      let boundary: number | undefined;
      for (let page = 0; page < 10000; page++) {
        check();
        const r = await request(
          base,
          token,
          `/sync?cursor=${s.cursor}&generation=${s.generation}${boundary === undefined ? '' : '&boundary=' + boundary}`,
        );
        check();
        if (r.status === 410 || s.snapshot) {
          await recoverSnapshot();
          boundary = undefined;
          continue;
        }
        const b = r.body;
        boundary = b.boundary;
        for (const reset of b.resets ?? [])
          if (reset.generation > s.generation) {
            const affected = (key: string) =>
              key.startsWith('day:')
                ? !reset.from ||
                  (key.slice(4) >= reset.from && key.slice(4) <= reset.through)
                : key === 'settings' && !reset.from;
            // Explicit reset wins within its scope. Unaffected operations are safely rebased to the new generation.
            s.pending = s.pending.filter((p) => !affected(p.key));
            for (const key of Object.keys(s.conflicts))
              if (affected(key)) delete s.conflicts[key];
            for (const key of Object.keys(s.documents))
              if (
                affected(key) &&
                s.documents[key].revision < Number(reset.revision ?? Infinity)
              )
                delete s.documents[key];
            s.generation = Number(reset.generation);
            s.pending = s.pending.map((p) => ({
              ...p,
              id: randomUUID(),
              generation: s.generation,
            }));
          }
        for (const change of b.changes) {
          s.documents[change.key] = {
            value: change.value,
            revision: change.revision,
          };
        }
        s.generation = Number(b.generation);
        s.cursor = b.cursor;
        await save(account, s);
        if (!b.more) return;
      }
      throw new Error('Sync download too large. Please contact support.');
    };
    await pull();
    if (s.reset) {
      const r = await request(base, token, '/sync', s.reset);
      check();
      if (r.status === 409) {
        delete s.reset;
        await save(account, s);
        throw new SyncError(
          409,
          'Data changed on another device. Review and confirm the reset again.',
        );
      }
      delete s.reset;
      await save(account, s);
      await pull();
    }
    for (const operation of [...s.pending]) {
      check();
      const r = await request(base, token, '/sync', operation);
      check();
      if (r.status === 409) {
        if (r.body.error === 'RESET_GENERATION_CHANGED') {
          await pull();
          throw new SyncError(
            409,
            'History was reset. Reconciliation will resume.',
          );
        }
        s.conflicts[operation.key] = {
          operation,
          remote: r.body.remote ??
            s.documents[operation.key] ?? { value: null, revision: 0 },
          reason: r.body.error,
        };
      } else {
        s.documents[operation.key] = {
          value: r.body.value,
          revision: r.body.revision,
        };
      }
      s.pending = s.pending.filter((p) => p.id !== operation.id);
      await save(account, s);
    }
    await pull();
    s.lastSync = new Date().toISOString();
    await save(account, s);
    return s;
  });
}
export async function resetOnline(
  account: string,
  base: string,
  token: string,
  range: unknown,
  active: () => boolean,
) {
  await synchronize(account, base, token, active);
  await serial(account, async () => {
    const s = await read(account);
    if (Object.keys(s.conflicts).length)
      throw new Error('Resolve conflicting changes before clearing data.');
    if (!s.reset)
      s.reset = {
        id: randomUUID(),
        version: 1,
        action: 'reset',
        range,
        generation: s.generation,
        baseRevision: s.cursor,
      };
    await save(account, s);
  });
  return synchronize(account, base, token, active);
}
