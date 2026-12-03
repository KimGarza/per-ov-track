import { randomUUID } from 'expo-crypto';
import { readStore, writeStore, storageLock, networkLock, deleteStore } from './storage';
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
  sent?: boolean;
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
  drafts?: Record<string, { value: unknown; base: unknown; generation?: number }>;
  hydrated?: boolean;
  migratedDrafts?: Record<string, true>;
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
  if (retired.has(account)) throw new Error('This account has been deleted.');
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
  const existing = s.pending.filter((p) => p.key === key).at(-1);
  const base = existing
    ? { value: existing.sent ? existing.value : existing.base, revision: existing.baseRevision }
    : (s.documents[key] ?? { value: null, revision: 0 });
  s.pending = s.pending.filter((p) => p.key !== key || p.sent);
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

    for (const [key, value] of Object.entries(
      typeof updates === 'function' ? updates(s) : updates,
    )) {
      if (s.reset && (key.startsWith('day:') || key === 'settings')) throw new Error('Finish the pending data reset before editing cycle data.');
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
export function migrate(account: string, updates: Record<string, Value>, legacyIds: Record<string, string> = {}) {
  return serial(account, async () => {
    const existing = await readStore(account);
    if (existing) return JSON.parse(existing) as Store;
    const s = empty();
    for (const [k, v] of Object.entries(updates)) {
      enqueue(s, k, v);
      // Legacy routes use a different receipt contract. Keep source IDs for migration diagnostics; never pretend an old receipt acknowledges a new payload.
      if (legacyIds[k]) (s.pending.at(-1)! as Operation & { legacyId?: string }).legacyId = legacyIds[k];
    }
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
    const data = await r.json().catch(() => ({}));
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
const workers = new Map<string, Promise<Store>>();
const canonical = (v: unknown): unknown => Array.isArray(v) ? v.map(canonical) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a],[b]) => a.localeCompare(b)).map(([key,value]) => [key,canonical(value)])) : v;
const equal = (a: unknown, b: unknown) => JSON.stringify(canonical(a ?? null)) === JSON.stringify(canonical(b ?? null));
function rebaseValue(base: Value, local: Value, remote: Value, key: string): Value | undefined {
  if (equal(base, remote) || equal(local, remote)) return local;
  if (equal(base, local)) return remote;
  if (!base || !local || !remote) return undefined;
  if (key === 'settings') return undefined;
  if (key.startsWith('day:')) {
    const group = (v: NonNullable<Value>) => Object.fromEntries(['kind','flow','mucus','confirmed','bleedingType','periodPosition','periodStart','unexpected'].map(k => [k,v[k] ?? null]));
    if (!equal(group(base), group(local)) && !equal(group(base), group(remote)) && !equal(group(local), group(remote))) return undefined;
  }
  const result = { ...remote };
  for (const field of new Set([...Object.keys(base), ...Object.keys(local)])) {
    if (equal(base[field], local[field])) continue;
    if (!equal(base[field], remote[field]) && !equal(local[field], remote[field])) return undefined;
    if (field in local) result[field] = local[field]; else delete result[field];
  }
  return result;
}
async function updateStore(account: string, update: (s: Store) => void, active: () => boolean) {
  return serial(account, async () => {
    if (!active()) throw new SyncError(null, 'Account changed');
    const s = await read(account);
    update(s);
    await save(account, s);
    return s;
  });
}
export function saveDraft(account: string, key: string, value: unknown, base: unknown, expectedGeneration?: number) {
  return serial(account, async () => {
    const s = await read(account);
    if (expectedGeneration !== undefined && expectedGeneration !== s.generation) throw new Error('Cycle history was cleared. Review the saved version before restoring this draft.');
    s.drafts = { ...s.drafts, [key]: { value, base, generation: s.generation } };
    await save(account, s);
  });
}
export function migrateDraft(account: string, key: string, value: unknown, base: unknown) {
  return serial(account, async () => {
    const s = await read(account);
    if (s.migratedDrafts?.[key]) return s;
    s.drafts ??= {};
    s.drafts[key] ??= { value, base, generation: s.generation };
    s.migratedDrafts = { ...s.migratedDrafts, [key]: true };
    await save(account, s);
    return s;
  });
}
export function discardDraft(account: string, key: string, expected?: unknown) {
  return serial(account, async () => {
    const s = await read(account);
    if (s.drafts && (expected === undefined || JSON.stringify(s.drafts[key]?.value) === JSON.stringify(expected))) delete s.drafts[key];
    await save(account, s);
  });
}
export function synchronize(account: string, base: string, token: string, active: () => boolean = () => true): Promise<Store> {
  const existing = workers.get(account);
  if (existing) return existing;
  const work = async () => {
    const check = () => { if (!active()) throw new SyncError(null, 'Account changed'); };
    const mutate = (change: (s: Store) => void) => updateStore(account, change, active);
    const recoverSnapshot = async () => {
      for (let page = 0; page < 10000; page++) {
        check();
        const current = await load(account);
        const stage = current.snapshot ?? { documents: {}, after: '' };
        const r = await request(base, token, `/sync?snapshot=1&after=${encodeURIComponent(stage.after)}${stage.boundary === undefined ? '' : '&boundary=' + stage.boundary}`);
        check();
        await mutate(s => {
          s.snapshot ??= { documents: {}, after: '' };
          for (const doc of r.body.documents) s.snapshot.documents[doc.key] = { value: doc.value, revision: doc.revision };
          s.snapshot.after = r.body.after;
          s.snapshot.boundary = r.body.boundary;
          if (!r.body.more) {
            s.documents = s.snapshot.documents;
            s.cursor = s.snapshot.boundary!;
            delete s.snapshot;
          }
        });
        if (!r.body.more) return;
      }
      throw new Error('Snapshot too large. Please contact support.');
    };
    const pull = async () => {
      let boundary: number | undefined;
      for (let page = 0; page < 10000; page++) {
        check();
        const current = await load(account);
        const r = await request(base, token, `/sync?cursor=${current.cursor}&generation=${current.generation}${boundary === undefined ? '' : '&boundary=' + boundary}`);
        check();
        if (r.status === 410 || current.snapshot) { await recoverSnapshot(); boundary = undefined; continue; }
        const b = r.body;
        boundary = b.boundary;
        await mutate(s => {
          for (const reset of b.resets ?? []) if (reset.generation > s.generation) {
            const affected = (key: string) => key.startsWith('day:') ? !reset.from || (key.slice(4) >= reset.from && key.slice(4) <= reset.through) : key === 'settings' && !reset.from;
            s.pending = s.pending.filter(p => !affected(p.key));
            for (const key of Object.keys(s.drafts ?? {})) {
              const day = /^(?:check-in|diary|reflection):(\d{4}-\d{2}-\d{2})$/.exec(key)?.[1];
              if ((day && affected('day:' + day)) || (key === 'cycle-profile' && !reset.from)) delete s.drafts![key];
            }
            for (const key of Object.keys(s.conflicts)) if (affected(key)) delete s.conflicts[key];
            for (const key of Object.keys(s.documents)) if (affected(key) && s.documents[key].revision < Number(reset.revision ?? Infinity)) delete s.documents[key];
            s.generation = Number(reset.generation);
            s.pending = s.pending.map(p => ({ ...p, id: randomUUID(), sent: false, generation: s.generation }));
          }
          for (const change of b.changes) if ((s.documents[change.key]?.revision ?? 0) <= change.revision) s.documents[change.key] = { value: change.value, revision: change.revision };
          s.generation = Number(b.generation);
          s.cursor = b.cursor;
          if (!b.more) s.hydrated = true;
        });
        if (!b.more) return;
      }
      throw new Error('Sync download too large. Please contact support.');
    };
    await pull();
    const reset = (await load(account)).reset;
    if (reset) {
      const r = await request(base, token, '/sync', reset);
      check();
      await mutate(s => { delete s.reset; });
      if (r.status === 409) throw new SyncError(409, 'Data changed on another device. Review and confirm the reset again.');
      await pull();
    }
    for (let count = 0; count < 10000; count++) {
      check();
      let operation: Operation | undefined;
      await mutate(s => { operation = s.pending.find(p => !s.conflicts[p.key]); if (operation) operation.sent = true; });
      if (!operation) break;
      const outgoing = { ...operation };
      delete outgoing.sent;
      delete (outgoing as Operation & { legacyId?: string }).legacyId;
      const r = await request(base, token, '/sync', outgoing);
      check();
      if (r.status === 409 && r.body.error === 'RESET_GENERATION_CHANGED') { await pull(); continue; }
      await mutate(s => {
        const newer = s.pending.filter(p => p.key === operation!.key && p.id !== operation!.id);
        s.pending = s.pending.filter(p => p.id !== operation!.id);
        if (r.status === 409) {
          const latest = newer.at(-1) ?? operation!;
          s.pending = s.pending.filter(p => p.key !== operation!.key);
          s.conflicts[operation!.key] = { operation: { ...operation!, value: latest.value }, remote: r.body.remote ?? s.documents[operation!.key] ?? { value: null, revision: 0 }, reason: r.body.error };
        } else {
          s.documents[operation!.key] = { value: r.body.value, revision: r.body.revision };
          for (const p of newer) {
            const merged = rebaseValue(operation!.value, p.value, r.body.value, p.key);
            if (merged === undefined) {
              s.pending = s.pending.filter(x => x.key !== p.key);
              s.conflicts[p.key] = { operation: p, remote: s.documents[p.key], reason: 'ENTRY_CONFLICT' };
            } else { p.base = r.body.value; p.baseRevision = r.body.revision; p.value = merged; }
          }
        }
      });
    }
    await pull();
    return mutate(s => { s.lastSync = new Date().toISOString(); });
  };
  // The network worker has its own cross-tab lock. Local transactions never wait for HTTP.
  const promise = (typeof networkLock === 'function' ? networkLock(account, work) : work()).finally(() => { if (workers.get(account) === promise) workers.delete(account); });
  workers.set(account, promise);
  return promise;
}
export async function resetOnline(
  account: string,
  base: string,
  token: string,
  range: unknown,
  active: () => boolean,
) {
  const before = await load(account);
  const fingerprint = (s: Store) => {
    const r = range as { scope?: string; from?: string; through?: string };
    const keys = new Set([...Object.keys(s.documents), ...s.pending.map(p => p.key), ...Object.keys(s.conflicts)]);
    return JSON.stringify([...keys].filter(key => key.startsWith('day:') ? r.scope === 'all' || (!!r.from && key.slice(4) >= r.from && key.slice(4) <= (r.through ?? '9999-12-31')) : key === 'settings' && r.scope === 'all').sort().map(key => [key, visible(s, key)]));
  };
  const result = await synchronize(account, base, token, active);
  if (before.reset) {
    if (JSON.stringify(before.reset.range) === JSON.stringify(range)) return result;
    throw new Error('The previous reset has finished. Review your new selection before clearing more data.');
  }
  if (fingerprint(before) !== fingerprint(result)) throw new Error('Saved records changed during verification. Review the selection and confirm again.');
  await serial(account, async () => {
    const s = await read(account);
    if (s.pending.some(p => p.key.startsWith('day:') || p.key === 'settings')) throw new Error('New edits arrived. Review the reset again.');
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
