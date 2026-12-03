import { useEffect, useRef, useState, type SetStateAction } from 'react';
import { useAuth } from '@/src/providers/AuthProvider';
import { useSync } from '@/src/providers/SyncProvider';
import { discardDraft, saveDraft } from '@/src/services/sync/engine';

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).sort(([a],[b]) => a.localeCompare(b)).map(([key,v]) => [key,stable(v)]));
  return value;
}
function fingerprint(key: string, value: unknown) {
  if (key === 'cycle-profile' && value && typeof value === 'object') {
    const fields = { ...value } as Record<string, unknown>;
    for (const name of ['questionnaireStatus', 'questionnaireStep', 'noticeDismissed', 'completed', 'profileVersion']) delete fields[name];
    return JSON.stringify(stable(fields));
  }
  return JSON.stringify(stable(value));
}
/** Drafts share account-scoped encrypted transactions, but never enter the cloud outbox. */
export function useRecordDraft<T>(key: string, record: T, ready = true) {
  const { profile } = useAuth();
  const { store } = useSync();
  const cycleDraft = /^(check-in:|diary:|reflection:|cycle-profile$)/.test(key);
  const generation = store?.generation ?? 0;
  const makeState = () => {
    const cached = store?.drafts?.[key];
    return { key, value: (cached?.value as T | undefined) ?? record, base: cached?.base ?? record, dirty: !!cached, remote: fingerprint(key, record), generation: cached?.generation ?? generation, cached: fingerprint(key, cached?.value) };
  };
  const [state, setState] = useState(makeState);
  const [error, setError] = useState('');
  const alive = useRef(true), latest = useRef(state);
  const serialized = fingerprint(key, record);
  const cachedVersion = fingerprint(key, store?.drafts?.[key]?.value);
  // Adjust only untouched forms or a new record identity. Dirty drafts survive incoming data.
  if (ready && (state.key !== key || (!state.dirty && (state.remote !== serialized || state.cached !== cachedVersion)))) setState(makeState());
  useEffect(() => { latest.current = state; }, [state]);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const setValue = (action: SetStateAction<T>) => {
    const previous = latest.current.key === key ? latest.current : state;
    const value = typeof action === 'function' ? (action as (v: T) => T)(previous.value) : action;
    const next = { ...previous, key, value, dirty: true };
    latest.current = next; setState(next);
    if (profile?.sub) void saveDraft(profile.sub, key, value, next.base, cycleDraft ? next.generation : undefined).then(() => {
      if (alive.current) setError('');
    }).catch(() => { if (alive.current) setError('Your draft could not be stored on this device. Keep this screen open and try saving again.'); });
  };
  const conflicted = state.dirty && (fingerprint(key, state.base) !== serialized || (cycleDraft && state.generation !== generation));
  const assertUnchanged = () => {
    if (!ready || state.key !== key) throw new Error('Wait for this record to load.');
    if (conflicted) throw new Error('This record changed while you were editing. Review the saved version below; your draft is kept.');
  };
  const clear = async (accepted?: T) => {
    if (profile?.sub) await discardDraft(profile.sub, key);
    const next = { key, value: accepted ?? state.value, base: accepted ?? record, dirty: false, remote: fingerprint(key, accepted ?? record), generation, cached: cachedVersion };
    latest.current = next; setState(next);
  };
  const reset = async () => { await clear(record); };
  const keepDraft = async () => {
    if (profile?.sub) await saveDraft(profile.sub, key, state.value, record, cycleDraft ? generation : undefined);
    const next = { ...state, base: record, remote: serialized, generation };
    latest.current = next; setState(next);
  };
  return { value: state.value, setValue, error, assertUnchanged, clear, reset, keepDraft, conflicted, ready: ready && state.key === key, dirty: state.dirty };
}
