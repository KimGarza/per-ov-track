import { journalOnly, mergeDocument } from "../../../server/api/sync-rules.mjs";
import { reportError } from "../diagnostics";
import { randomUUID } from "expo-crypto";
import {
  readStore,
  writeStore,
  storageLock,
  networkLock,
  deleteStore,
} from "./storage";
const journalDay = (key: string) => /^(?:journal|journal-history):(\d{4}-\d{2}-\d{2}):/.exec(key)?.[1];
export type JournalFault = "corrupt" | "conflict" | "concurrent" | "missing" | "mismatch" | "server" | "pause" | "offline" | "drop" | "delay" | "local" | "migration" | "reject" | "refresh" | "timeout";
const faults = new Map<string, Set<JournalFault>>();
export function simulateJournal(account: string, fault: JournalFault | "resume") {
  if (!__DEV__) return;
  if (fault === "resume") { faults.delete(account); return; }
  const active = faults.get(account) ?? new Set<JournalFault>();
  active.add(fault);
  faults.set(account, active);
}
export function takeFault(account: string, fault: JournalFault) {
  return typeof __DEV__ !== "undefined" && __DEV__ && faults.get(account)?.delete(fault);
}
const isJournalPage = (key: string) => key.startsWith("journal:");
const isResettable = (key: string) => key.startsWith("day:") || isJournalPage(key) || key === "settings";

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
  batchId?: string;
  origin?: "migration";
  blocked?: string;
  afterReset?: boolean;
  afterCycleReset?: boolean;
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
  recovery?: Record<string, Conflict[]>;
  lastSync?: string;
  drafts?: Record<
    string,
    { value: unknown; base: unknown; generation?: number }
  >;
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
    action: "reset";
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
const channel =
  typeof window !== "undefined" && typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("crimson-store-events")
    : null;
channel?.addEventListener("message", (event) => {
  if (typeof event.data === "string")
    listeners.get(event.data)?.forEach((fn) => fn());
});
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
  if (retired.has(account)) throw new Error("This account has been deleted.");
  if (!raw) return empty();
  const s = JSON.parse(raw);
  if (s.version !== 1) throw new Error("Update the app to read saved records.");
  return s;
}
export function load(account: string) {
  return serial(account, () => read(account));
}
async function save(account: string, s: Store) {
  if (retired.has(account)) throw new Error("This account has been deleted.");
  await writeStore(account, JSON.stringify(s));
  emit(account);
  channel?.postMessage(account);
}
export function visible(s: Store, key: string): Value {
  const conflict = s.conflicts[key];
  if (conflict) return conflict.operation.value;
  const pending = s.pending.filter((p) => p.key === key).at(-1);
  return pending ? pending.value : (s.documents[key]?.value ?? null);
}
function editGeneration(s: Store) {
  if (!s.reset) return s.generation;
  const range = s.reset.range as { scope?: string; months?: string[] };
  return s.generation + (range.scope === "months" ? new Set(range.months).size : 1);
}

const containsPlainJournal = (value: Value) => !!value && ("diary" in value || "diaryStyle" in value);
function omitPlainJournal(value: Value): Value {
  if (!containsPlainJournal(value) || !value) return value;
  const { diary: _diary, diaryStyle: _style, ...rest } = value;
  return Object.keys(rest).some(key => !['date', 'confirmed', 'deleted'].includes(key) && rest[key] != null)
    ? rest : null;
}

function enqueue(s: Store, key: string, value: Value, batchId?: string) {
  const existing = s.pending.filter((p) => p.key === key && !p.blocked).at(-1);
  const base = existing
    ? {
        value: existing.sent ? existing.value : existing.base,
        revision: existing.baseRevision,
      }
    : (s.documents[key] ?? { value: null, revision: 0 });
  s.pending = s.pending.filter((p) => p.key !== key || (p.sent && !p.blocked));
  // Never modify a sent operation's identity/payload: callers serialize network and edits.
  const protectedDay = key.startsWith("day:") && !!s.documents["journal-vault"]?.value;
  s.pending.push({
    id: randomUUID(),
    ...(batchId ? { batchId } : {}),
    version: 1,
    key,
    value: protectedDay ? omitPlainJournal(value) : value,
    base: protectedDay ? omitPlainJournal(base.value) : base.value,
    baseRevision: base.revision,
    generation:
      s.reset && isResettable(key)
        ? editGeneration(s)
        : s.generation,
    ...(s.reset && isResettable(key)
      ? { afterReset: true }
      : {}),
    device: s.device,
    createdAt: new Date().toISOString(),
  });
  delete s.conflicts[key];
}
export function blockedCycleKeys(store: Store): string[] {
  return [...new Set(store.pending
    .filter(operation => operation.blocked && (operation.key === "settings" || operation.key.startsWith("day:")))
    .map(operation => operation.key))].sort();
}

export type CalendarReviewKind = "check-in" | "journal" | "reflection";

export function blockedCalendarReviews(store: Store) {
  const dates = new Map<string, Set<CalendarReviewKind>>();
  for (const operation of store.pending) {
    if (!operation.blocked || !/^day:\d{4}-\d{2}-\d{2}$/.test(operation.key)) continue;
    const date = operation.key.slice(4);
    const editors = dates.get(date) ?? new Set<CalendarReviewKind>();
    const changed = [...new Set([
      ...Object.keys(operation.base ?? {}), ...Object.keys(operation.value ?? {}),
    ])].filter(field => field !== "date" &&
      JSON.stringify(operation.base?.[field] ?? null) !== JSON.stringify(operation.value?.[field] ?? null),
    );
    if (!changed.length) editors.add("check-in");
    for (const field of changed)
      editors.add(field === "diary" || field === "diaryStyle" ? "journal"
        : field === "reflection" ? "reflection" : "check-in");
    dates.set(date, editors);
  }
  return [...dates].sort(([a], [b]) => a.localeCompare(b))
    .map(([date, editors]) => ({ date, editors: [...editors] }));
}

export type Updates =
  | Record<string, Value>
  | ((s: Store) => Record<string, Value> | Promise<Record<string, Value>>);
export class DraftResetError extends Error {
  constructor() { super("This entry was cleared. Review the current record before saving."); }
}

export type DraftCommit = {
  generation: number;
  draft?: { key: string; value: unknown };
};

export function edit(account: string, updates: Updates, commit?: DraftCommit) {
  return serial(account, async () => {
    const s = await read(account);
    if (commit && s.generation !== commit.generation)
      throw new DraftResetError();
    const batchId = randomUUID();
    const next = typeof updates === "function" ? await updates(s) : updates;
    if (Object.hasOwn(next, "settings") && s.conflicts.settings?.reason === "pregnancy-edit")
      throw new Error("Review the synced pregnancy report before saving.");
    for (const [key, value] of Object.entries(next)) {
      // A new explicit save supersedes this entity's old conflict without asking the user.
      if (s.conflicts[key]) {
        if (isJournalPage(key)) throw new Error("Resolve the journal conflict before saving.");
        const old = s.conflicts[key];
        s.recovery ??= {};
        (s.recovery[key] ??= []).push(old);
        const latest = s.documents[key];
        if (!latest || latest.revision < old.remote.revision)
          s.documents[key] = old.remote;
        delete s.conflicts[key];
      }
      enqueue(s, key, value, batchId);
    }
    const draft = commit?.draft;
    if (draft && s.drafts?.[draft.key] &&
      JSON.stringify(s.drafts[draft.key].value) === JSON.stringify(draft.value))
      delete s.drafts[draft.key];
    await save(account, s);
    return s;
  });
}
export function migrate(
  account: string,
  updates: Record<string, Value>,
  legacyIds: Record<string, string> = {},
) {
  return serial(account, async () => {
    const existing = await readStore(account);
    if (existing) return JSON.parse(existing) as Store;
    const s = empty();
    for (const [k, v] of Object.entries(updates)) {
      enqueue(s, k, v);
      // Legacy routes use a different receipt contract. Keep source IDs for migration diagnostics; never pretend an old receipt acknowledges a new payload.
      if (!legacyIds[k]) s.pending.at(-1)!.origin = "migration";
      if (legacyIds[k])
        (s.pending.at(-1)! as Operation & { legacyId?: string }).legacyId =
          legacyIds[k];
    }
    await save(account, s);
    return s;
  });
}
export function resolveConflict(
  account: string,
  key: string,
  choice: "local" | "remote",
) {
  return serial(account, async () => {
    const s = await read(account),
      c = s.conflicts[key];
    if (!c) return;
    const current = s.documents[key];
    if (!current || current.revision < c.remote.revision)
      s.documents[key] = c.remote;
    if (c.reason === "pregnancy-edit") {
      s.recovery ??= {};
      (s.recovery[key] ??= []).push(c);
    }
    delete s.conflicts[key];
    if (choice === "local") enqueue(s, key, c.operation.value);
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
      method: body === undefined ? "GET" : "POST",
      signal: abort.signal,
      headers: {
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok && r.status !== 409 && r.status !== 410)
      throw Object.assign(
        new SyncError(r.status, "The service could not complete this request."),
        {
          code: typeof data.error === "string" ? data.error : undefined,
          requestId:
            r.headers?.get?.("x-amzn-requestid") ??
            r.headers?.get?.("apigw-requestid"),
        },
      );
    return { status: r.status, body: data };
  } catch (e) {
    reportError(
      "sync-request",
      e,
      e instanceof SyncError
        ? {
            status: e.status,
            code: (e as SyncError & { code?: string }).code,
            requestId: (e as SyncError & { requestId?: string }).requestId,
          }
        : {},
    );
    if (e instanceof SyncError) throw e;
    throw new SyncError(
      null,
      "Could not connect. Your saved device data is kept.",
    );
  } finally {
    clearTimeout(timer);
  }
}
const workers = new Map<string, Promise<Store>>();
function rebaseValue(
  base: Value,
  local: Value,
  remote: Value,
  key: string,
): Value | undefined {
  return mergeDocument(base, local, remote, key, true).value as Value;
}
async function updateStore(
  account: string,
  update: (s: Store) => void,
  active: () => boolean,
) {
  return serial(account, async () => {
    if (!active()) throw new SyncError(null, "Account changed");
    const s = await read(account);
    update(s);
    await save(account, s);
    return s;
  });
}
export function saveDraft(
  account: string,
  key: string,
  value: unknown,
  base: unknown,
  expectedGeneration?: number,
) {
  return serial(account, async () => {
    const s = await read(account);
    if (expectedGeneration !== undefined && expectedGeneration !== s.generation)
      throw new Error("This entry was cleared. Reopen it before saving.");
    s.drafts = {
      ...s.drafts,
      [key]: {
        value,
        base,
        generation: editGeneration(s),
      },
    };
    await save(account, s);
  });
}
export function migrateDraft(
  account: string,
  key: string,
  value: unknown,
  base: unknown,
) {
  return serial(account, async () => {
    const s = await read(account);
    if (s.migratedDrafts?.[key]) return s;
    s.drafts ??= {};
    s.drafts[key] ??= {
      value,
      base,
      generation: editGeneration(s),
    };
    s.migratedDrafts = { ...s.migratedDrafts, [key]: true };
    await save(account, s);
    return s;
  });
}
export function discardDraft(account: string, key: string, expected?: unknown) {
  return serial(account, async () => {
    const s = await read(account);
    if (
      s.drafts &&
      (expected === undefined ||
        JSON.stringify(s.drafts[key]?.value) === JSON.stringify(expected))
    )
      delete s.drafts[key];
    await save(account, s);
  });
}
export function synchronize(
  account: string,
  base: string,
  token: string,
  active: () => boolean = () => true,
  downloadOnly = false,
): Promise<Store> {
  const existing = workers.get(account);
  if (existing) return existing;
  const work = async () => {
    if (faults.get(account)?.has("pause") || takeFault(account, "offline"))
      throw new SyncError(null, "Development sync paused");
    if (takeFault(account, "server")) throw new SyncError(503, "Development server unavailable");
    if (takeFault(account, "refresh")) throw new SyncError(401, "Development session expired");
    const check = () => {
      if (!active()) throw new SyncError(null, "Account changed");
    };
    const mutate = (change: (s: Store) => void) =>
      updateStore(account, change, active);
    const recoverSnapshot = async () => {
      for (let page = 0; page < 10000; page++) {
        check();
        const current = await load(account);
        const stage = current.snapshot ?? { documents: {}, after: "" };
        const r = await request(
          base,
          token,
          `/sync?snapshot=1&after=${encodeURIComponent(stage.after)}${stage.boundary === undefined ? "" : "&boundary=" + stage.boundary}`,
        );
        check();
        await mutate((s) => {
          s.snapshot ??= { documents: {}, after: "" };
          for (const doc of r.body.documents)
            s.snapshot.documents[doc.key] = {
              value: doc.value,
              revision: doc.revision,
            };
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
      throw new Error(
        "Could not retrieve all saved records. Please try again.",
      );
    };
    const pull = async () => {
      let boundary: number | undefined;
      for (let page = 0; page < 10000; page++) {
        check();
        const current = await load(account);
        const r = await request(
          base,
          token,
          `/sync?cursor=${current.cursor}&generation=${current.generation}${boundary === undefined ? "" : "&boundary=" + boundary}`,
        );
        check();
        if (r.status === 410 || current.snapshot) {
          await recoverSnapshot();
          boundary = undefined;
          continue;
        }
        const b = r.body;
        boundary = b.boundary;
        await mutate((s) => {
          for (const reset of b.resets ?? [])
            if (reset.generation > s.generation) {
              const affected = (key: string) => {
                const privateDay = journalDay(key);
                if (privateDay && (reset.mode === "cycle" || reset.mode === "tracking")) return false;
                const day = privateDay ?? (key.startsWith("day:") ? key.slice(4) : undefined);
                return day ? !reset.from || (day >= reset.from && day <= reset.through)
                  : key === "settings" && !reset.from;
              };
              s.pending = s.pending.flatMap((p) => {
                if (!affected(p.key) || (p.afterReset && !p.afterCycleReset && p.generation >= reset.generation))
                  return [p];
                if ((reset.mode !== "cycle" && reset.mode !== "tracking") || !p.key.startsWith("day:")) return [];
                const base = journalOnly(p.base, reset.mode !== "tracking");
                const value = journalOnly(p.value, reset.mode !== "tracking");
                if (JSON.stringify(base) === JSON.stringify(value)) return [];
                return [{ ...p, base, value, blocked: undefined, afterReset: true, afterCycleReset: true }];
              });
              for (const key of Object.keys(s.drafts ?? {})) {
                const privateDay = /^journal-device-history:(\d{4}-\d{2}-\d{2}):/.exec(key)?.[1];
                const day = privateDay ??
                  /^(?:check-in|diary|reflection):(\d{4}-\d{2}-\d{2})$/.exec(
                    key,
                  )?.[1];
                if (
                  (day && affected("day:" + day)) ||
                  (["cycle-profile", "cycle-settings"].includes(key) &&
                    !reset.from)
                )
                  if ((s.drafts![key].generation ?? 0) < reset.generation) {
                    if ((reset.mode === "cycle" || reset.mode === "tracking") && (privateDay || /^diary:/.test(key)) ||
                        reset.mode === "cycle" && /^reflection:/.test(key)) continue;
                    if (reset.mode === "cycle" && key.startsWith("check-in:")) {
                      const draft = s.drafts![key];
                      const value = draft.value as { entry?: unknown } | null;
                      const base = draft.base as { entry?: unknown } | null;
                      if (JSON.stringify(value?.entry) !== JSON.stringify(base?.entry)) {
                        draft.value = { entry: value?.entry, kind: null, confirmed: true };
                        draft.base = { entry: base?.entry, kind: null, confirmed: true };
                        continue;
                      }
                    }
                    delete s.drafts![key];
                  }
              }
              for (const key of Object.keys(s.conflicts))
                if (affected(key)) delete s.conflicts[key];
              for (const key of Object.keys(s.recovery ?? {}))
                if (affected(key)) delete s.recovery![key];
              for (const key of Object.keys(s.documents))
                if (
                  affected(key) &&
                  s.documents[key].revision < Number(reset.revision ?? Infinity)
                )
                  delete s.documents[key];
              s.generation = Number(reset.generation);
              const batchIds = new Map<string, string>();
              s.pending = s.pending.map((p) => {
                if (p.batchId && !batchIds.has(p.batchId))
                  batchIds.set(p.batchId, randomUUID());
                return {
                  ...p,
                  id: randomUUID(),
                  sent: false,
                  generation: p.afterReset ? Math.max(p.generation, s.generation) : s.generation,
                  ...(p.batchId ? { batchId: batchIds.get(p.batchId) } : {}),
                };
              });
              for (const draft of Object.values(s.drafts ?? {}))
                draft.generation = Math.max(draft.generation ?? 0, s.generation);
            }
          for (const change of b.changes)
            if ((s.documents[change.key]?.revision ?? 0) <= change.revision)
              s.documents[change.key] = {
                value: change.value,
                revision: change.revision,
              };
          for (const [key, c] of Object.entries(s.conflicts))
            if (s.documents[key]?.revision > c.remote.revision)
              c.remote = s.documents[key];
          s.generation = Number(b.generation);
          s.cursor = b.cursor;
          if (!b.more) {
            s.hydrated = true;
            for (const p of s.pending)
              if (p.afterReset && p.generation <= s.generation) {
                const latest = s.documents[p.key] ?? {
                  value: null,
                  revision: 0,
                };
                if (p.afterCycleReset) {
                  p.value = rebaseValue(p.base, p.value, latest.value, p.key) ?? latest.value;
                  delete p.afterCycleReset;
                }
                p.base = latest.value;
                p.baseRevision = latest.revision;
                delete p.afterReset;
              }
          }
        });
        if (!b.more) return;
      }
      throw new Error(
        "Could not retrieve all saved records. Please try again.",
      );
    };
    await pull();
    await mutate((s) => {
      for (const [key, c] of Object.entries(s.conflicts)) {
        if (isJournalPage(key) || c.reason === "pregnancy-edit") continue;
        s.recovery ??= {};
        (s.recovery[key] ??= []).push(c);
        const latest =
          s.documents[key]?.revision >= c.remote.revision
            ? s.documents[key]
            : c.remote;
        s.documents[key] = latest;
        delete s.conflicts[key];
        enqueue(
          s,
          key,
          mergeDocument(
            c.operation.base,
            c.operation.value,
            latest.value,
            key,
            true,
          ).value as Value,
        );
      }
    });
    const reset = (await load(account)).reset;
    if (reset) {
      const r = await request(base, token, "/sync", reset);
      check();
      await mutate((s) => {
        delete s.reset;
        if (r.status === 409)
          for (const p of s.pending)
            if (p.afterReset) {
              p.generation = s.generation;
              delete p.afterReset;
            }
      });
      if (r.status === 409)
        throw new SyncError(
          409,
          "New records were found. Check the selected dates and confirm again.",
        );
      await pull();
    }
    if (downloadOnly) return load(account);
    for (let count = 0; count < 10000; count++) {
      check();
      let operations: Operation[] = [];
      await mutate((s) => {
        if (s.documents["journal-vault"]?.value) {
          const vault = s.documents["journal-vault"].value;
          for (const op of s.pending) {
            if (isJournalPage(op.key) && op.value && op.value.keyId !== vault.keyId)
              op.blocked = "journal-rekey";
          }
          for (const operation of s.pending)
            if (operation.key.startsWith("day:") && (containsPlainJournal(operation.value) || containsPlainJournal(operation.base)))
              operation.blocked ??= "legacy-journal";
        }
        const first = s.pending.find((p) => !p.blocked && !s.conflicts[p.key]);
        if (first) {
          operations = first.batchId
            ? s.pending.filter((p) => p.batchId === first.batchId && !p.blocked)
            : [first];
          operations.forEach((p) => (p.sent = true));
        }
      });
      if (!operations.length) break;
      if (takeFault(account, "delay")) await new Promise(resolve => setTimeout(resolve, 6000));
      check();
      const outgoing = operations.map((p) => {
        const v = { ...p };
        delete v.sent;
        delete v.blocked;
        delete v.afterReset;
        delete v.afterCycleReset;
        delete (v as Operation & { legacyId?: string }).legacyId;
        const changesPregnancy = v.key === "settings" && ["pregnancyReports", "trackingPauses"].some(key =>
          JSON.stringify(v.base?.[key]) !== JSON.stringify(v.value?.[key]));
        return changesPregnancy ? { ...v, pregnancyMergeVersion: 1 } : v;
      });
      let r;
      try {
        const conflictTarget = operations.find(op => isJournalPage(op.key));
        if (conflictTarget && takeFault(account, "conflict")) {
          const remote = (await load(account)).documents[conflictTarget.key] ?? { value: null, revision: 0 };
          r = { status: 409, body: { error: "ENTRY_CONFLICT", remote: { key: conflictTarget.key, ...remote } } };
        } else r = await request(
          base,
          token,
          "/sync",
          operations.length > 1
            ? {
                id: operations[0].batchId,
                version: 1,
                action: "batch",
                operations: outgoing,
              }
            : outgoing[0],
        );
      } catch (error) {
        if (
          error instanceof SyncError &&
          [400, 422].includes(error.status ?? 0)
        ) {
          await mutate((s) => {
            for (const p of s.pending)
              if (operations.some((o) => o.id === p.id))
                p.blocked = "invalid-document";
          });
          reportError("sync-isolated-operation", error, {
            status: error.status,
            operationId: operations[0].id,
          });
          continue;
        }
        throw error;
      }
      check();
      if (takeFault(account, "drop")) throw new SyncError(null, "Development response dropped");
      if (r.status === 409 && r.body.error === "RESET_GENERATION_CHANGED") {
        await pull();
        continue;
      }
      if (r.status === 409 && r.body.error === "PREGNANCY_REPORT_CONFLICT" && r.body.remote?.key === "settings") {
        const { value, revision } = r.body.remote;
        await mutate((s) => {
          const operation = operations.find(p => p.key === "settings");
          if (!operation) return;
          s.conflicts.settings = { operation, remote: { value, revision }, reason: "pregnancy-edit" };
          s.recovery ??= {};
          for (const pending of operations) {
            if (pending.key === "settings") continue;
            const remote = s.documents[pending.key] ?? { value: null, revision: 0 };
            (s.recovery[pending.key] ??= []).push({ operation: pending, remote, reason: "pregnancy-edit" });
          }
          s.pending = s.pending.filter(p => !operations.some(item => item.id === p.id));
        });
        continue;
      }
      if (r.status === 409 && r.body.error === "ENTRY_CONFLICT" &&
        typeof r.body.remote?.key === "string" && isJournalPage(r.body.remote.key)) {
        const { key, value, revision } = r.body.remote;
        await mutate((s) => {
          const operation = s.pending.filter(p => p.key === key).at(-1);
          if (!operation) return;
          s.conflicts[key] = { operation, remote: { value, revision }, reason: "journal-edit" };
          const batchId = operations[0].batchId;
          s.pending = s.pending.filter(p => p.key !== key).map(p => batchId && p.batchId === batchId
            ? { ...p, sent: false, batchId: undefined } : p);
        });
        continue;
      }
      if (r.status === 409) {
        await mutate((s) => {
          for (const p of s.pending)
            if (operations.some((o) => o.id === p.id))
              p.blocked = "protocol-rejected";
        });
        reportError(
          "sync-protocol-rejection",
          new Error("Operation rejected"),
          { status: 409, code: r.body.error, operationId: operations[0].id },
        );
        continue;
      }
      await mutate((s) => {
        for (let index = 0; index < operations.length; index++) {
          const operation = operations[index],
            body = r.body.batch ? r.body.results[index] : r.body;
          const acknowledged = s.pending.findIndex((p) => p.id === operation.id);
          const newer = s.pending.filter(
            (p, index) => p.key === operation.key && index > acknowledged && !p.blocked,
          );
          s.pending = s.pending.filter((p, index) =>
            p.id !== operation.id && !(p.key === operation.key && p.blocked && index < acknowledged),
          );
          if ((s.documents[operation.key]?.revision ?? 0) <= body.revision)
            s.documents[operation.key] = {
              value: body.value,
              revision: body.revision,
            };
          for (const p of newer) {
            if (!isJournalPage(p.key)) p.value = rebaseValue(operation.value, p.value, body.value, p.key)!;
            p.base = p.key.startsWith("day:") && s.documents["journal-vault"]?.value
              ? omitPlainJournal(body.value) : body.value;
            p.baseRevision = body.revision;
          }
        }
      });
    }
    await pull();
    return mutate((s) => {
      s.lastSync = new Date().toISOString();
    });
  };
  // The network worker has its own cross-tab lock. Local transactions never wait for HTTP.
  const promise = (
    typeof networkLock === "function" ? networkLock(account, work) : work()
  ).finally(() => {
    if (workers.get(account) === promise) workers.delete(account);
  });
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
    const r = range as { scope?: string; from?: string; through?: string; months?: string[] };
    const keys = new Set([
      ...Object.keys(s.documents),
      ...s.pending.map((p) => p.key),
      ...Object.keys(s.conflicts),
    ]);
    return JSON.stringify(
      [...keys]
        .filter((key) => {
          const privateDay = journalDay(key);
          if (privateDay && ["cycle", "tracking"].includes((range as { mode?: string }).mode ?? "")) return false;
          const date = privateDay ?? (key.startsWith("day:") ? key.slice(4) : undefined);
          return date ? r.scope === "all" ||
            (r.scope === "months" && r.months?.includes(date.slice(0, 7))) ||
            (!!r.from && date >= r.from && date <= (r.through ?? "9999-12-31"))
            : key === "settings";
        })
        .sort()
        .map((key) => [key, visible(s, key)]),
    );
  };
  const result = await synchronize(account, base, token, active, true);
  if (before.reset) {
    if (JSON.stringify(before.reset.range) === JSON.stringify(range))
      return result;
    throw new Error(
      "Your previous clearing request finished. Check the dates before continuing.",
    );
  }
  if (fingerprint(before) !== fingerprint(result))
    throw new Error(
      "New records were found. Check the selected dates and confirm again.",
    );
  await serial(account, async () => {
    const s = await read(account);
    if (fingerprint(before) !== fingerprint(s))
      throw new Error("Your saved records changed. Check the selected dates and confirm again.");

    if (!s.reset)
      s.reset = {
        id: randomUUID(),
        version: 1,
        action: "reset",
        range,
        generation: s.generation,
        baseRevision: s.cursor,
      };
    await save(account, s);
  });
  return synchronize(account, base, token, active);
}

// Run a journal-only upgrade under the existing account storage lock so the
// network worker cannot interleave with the rewrite of device-only drafts.
export function upgradeJournalStorage(account: string, upgrade: (state: Store) => Promise<void>) {
  return serial(account, async () => {
    const state = await read(account);
    await upgrade(state);
    await save(account, state);
  });
}
