import { reportError } from "@/src/services/diagnostics";
import { useEffect, useRef, useState, type SetStateAction } from "react";
import { useAuth } from "@/src/providers/AuthProvider";
import { useSync } from "@/src/providers/SyncProvider";
import { discardDraft, saveDraft } from "@/src/services/sync/engine";

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, v]) => [key, stable(v)]),
    );
  return value;
}
function fingerprint(key: string, value: unknown) {
  if (key === "cycle-profile" && value && typeof value === "object") {
    const fields = { ...value } as Record<string, unknown>;
    for (const name of [
      "questionnaireStatus",
      "questionnaireStep",
      "noticeDismissed",
      "completed",
      "profileVersion",
    ])
      delete fields[name];
    return JSON.stringify(stable(fields));
  }
  return JSON.stringify(stable(value));
}
function mergeDraft<T>(base: T, local: T, remote: T): T {
  if (JSON.stringify(local) === JSON.stringify(base)) return remote;
  if (
    base &&
    local &&
    remote &&
    typeof base === "object" &&
    typeof local === "object" &&
    typeof remote === "object" &&
    !Array.isArray(local)
  ) {
    const result = { ...remote } as Record<string, unknown>;
    for (const field of new Set([
      ...Object.keys(base),
      ...Object.keys(local),
    ])) {
      const b = (base as Record<string, unknown>)[field],
        l = (local as Record<string, unknown>)[field],
        r = (remote as Record<string, unknown>)[field];
      if (JSON.stringify(b) !== JSON.stringify(l))
        result[field] = mergeDraft(b, l, r);
    }
    return result as T;
  }
  return local;
}
export type DraftStorage<T> = {
  cached?: { value: T; base: T; generation?: number };
  save: (key: string, value: T, base: T, generation: number | undefined) => Promise<unknown>;
  discard: (key: string) => Promise<void>;
  mergeRemote?: boolean;
};

/** Drafts share account-scoped encrypted transactions, but never enter the cloud outbox. */
export function useRecordDraft<T>(
  key: string,
  record: T,
  ready = true,
  reconcile?: (base: T, local: T, remote: T, merged: T) => T,
  storage?: DraftStorage<T>,
) {
  const { profile } = useAuth();
  const { store } = useSync();
  const cycleDraft =
    /^(check-in:|diary:|reflection:|cycle-profile$|cycle-settings$)/.test(key);
  const generation = store?.generation ?? 0;
  const cachedDraft = storage ? storage.cached : store?.drafts?.[key];
  const customSave = storage?.save;
  const makeState = () => {
    const cached = cachedDraft;
    return {
      key,
      value: (cached?.value as T | undefined) ?? record,
      base: cached?.base ?? record,
      dirty: !!cached,
      remote: fingerprint(key, record),
      generation: cached?.generation ?? generation,
      cached: fingerprint(key, cached?.value),
      needsRebaseSave: false,
    };
  };
  const [state, setState] = useState(makeState);
  const [error, setError] = useState("");
  const alive = useRef(true),
    latest = useRef(state);
  const serialized = fingerprint(key, record);
  const cachedVersion = fingerprint(key, cachedDraft?.value);
  const reconciledReset = cycleDraft && state.generation !== generation &&
    (!cachedDraft || cachedDraft.generation === generation);
  // Reload the draft after reset reconciliation. Other incoming edits keep local changes.
  if (
    ready &&
    (state.key !== key || reconciledReset ||
      (!state.dirty &&
        (state.remote !== serialized || state.cached !== cachedVersion)))
  )
    setState(makeState());
  else if (storage?.mergeRemote !== false && ready && state.dirty && (state.remote !== serialized || state.generation !== generation)) {
    const base = state.base as T;
    const merged = mergeDraft(base, state.value, record);
    setState({
      ...state,
      value: reconcile ? reconcile(base, state.value, record, merged) : merged,
      base: record,
      remote: serialized,
      generation,
      needsRebaseSave: true,
    });
  }
  useEffect(() => {
    latest.current = state;
    if (state.needsRebaseSave && profile?.sub) {
      const version = cycleDraft ? state.generation : undefined;
      const saved = customSave
        ? customSave(state.key, state.value, state.base as T, version)
        : saveDraft(profile.sub, state.key, state.value, state.base, version);
      void saved.catch((error) => reportError("draft-reconcile", error));
    }
  }, [state, profile?.sub, cycleDraft, customSave]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const setValue = (action: SetStateAction<T>) => {
    const previous = latest.current.key === key ? latest.current : state;
    const value =
      typeof action === "function"
        ? (action as (v: T) => T)(previous.value)
        : action;
    const next = { ...previous, key, value, dirty: true, needsRebaseSave: false };
    latest.current = next;
    setState(next);
    if (profile?.sub) {
      const version = cycleDraft ? next.generation : undefined;
      const saved = customSave
        ? customSave(key, value, next.base as T, version)
        : saveDraft(profile.sub, key, value, next.base, version);
      void saved.then(() => {
        if (alive.current) setError("");
      }).catch((error) => {
        reportError("draft-save", error);
        if (alive.current)
          setError("Your draft could not be stored on this device. Keep this screen open and try saving again.");
      });
    }
  };
  const conflicted = false;
  const assertUnchanged = () => {
    if (!ready || state.key !== key)
      throw new Error("Wait for this record to load.");
  };
  const commitGuard = () => {
    assertUnchanged();
    return { generation, draft: { key, value: state.value } };
  };
  const pendingCommit = () => {
    const current = latest.current;
    if (!current.dirty || current.key !== key || !ready) return undefined;
    return { value: current.value, base: current.base as T, guard: { generation: current.generation, draft: { key, value: current.value } } };
  };
  const markSaved = (accepted?: T, expected?: T) => {
    if (expected !== undefined && (latest.current.key !== key || latest.current.value !== expected)) return;
    const next = {
      key,
      value: accepted ?? state.value,
      base: accepted ?? record,
      dirty: false,
      remote: fingerprint(key, accepted ?? record),
      generation,
      cached: cachedVersion,
      needsRebaseSave: false,
    };
    latest.current = next;
    setState(next);
  };
  const clear = async (accepted?: T) => {
    if (storage) await storage.discard(key);
    else if (profile?.sub) await discardDraft(profile.sub, key);
    markSaved(accepted);
  };
  const reset = async () => {
    await clear(record);
  };
  const keepDraft = async () => {
    const version = cycleDraft ? generation : undefined;
    if (customSave) await customSave(key, state.value, record, version);
    else if (profile?.sub) await saveDraft(profile.sub, key, state.value, record, version);
    const next = { ...state, base: record, remote: serialized, generation, needsRebaseSave: false };
    latest.current = next;
    setState(next);
  };
  return {
    value: state.value,
    setValue,
    error,
    assertUnchanged,
    commitGuard,
    pendingCommit,
    markSaved,
    clear,
    reset,
    keepDraft,
    conflicted,
    ready: ready && state.key === key,
    dirty: state.dirty,
  };
}
