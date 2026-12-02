import {
  createContext,
  useContext,
  useMemo,
  useCallback,
  type PropsWithChildren,
} from 'react';
import { type Store } from '@/src/services/sync/engine';
import { useSync, visible } from '@/src/providers/SyncProvider';
import {
  applyRemote,
  changedDates,
  entryForDay,
  type SyncEntry,
} from '@/src/services/cycleSync';
import {
  applyLoggedRange,
  dateKey,
  emptyCycleData,
  parseDate,
  type CycleObservation,
  type DiaryStyle,
  type CycleData,
  type CycleKind,
  type JournalEntry,
  type ReflectionEntry,
} from '@/utils/cycle';
import { defaultOnboarding, type CycleOnboarding } from '@/utils/onboarding';
function cycleFromStore(store: Store | null) {
  let next = emptyCycleData();
  if (store) {
    const keys = new Set([
      ...Object.keys(store.documents),
      ...store.pending.map((p) => p.key),
      ...Object.keys(store.conflicts),
    ]);
    for (const key of keys)
      if (key.startsWith('day:')) {
        const v = visible(store, key);
        if (v)
          next = applyRemote(next, { ...v, date: key.slice(4) } as SyncEntry);
      }
  }
  return next;
}
function useCycleState() {
  const sync = useSync();
  const { store } = sync;
  const data = useMemo(() => cycleFromStore(store), [store]);
  const onboarding = useMemo(
    () =>
      ({
        ...defaultOnboarding(),
        ...(store ? visible(store, 'settings') : null),
      }) as CycleOnboarding,
    [store],
  );
  const commit = useCallback(
    async (update: (previous: CycleData) => CycleData) => {
      await sync.write((current) => {
        const before = cycleFromStore(current),
          next = update(before);
        const updates: Record<string, Record<string, unknown> | null> = {};
        for (const date of changedDates(before, next)) {
          const entry = entryForDay(next, date);
          updates['day:' + date] = entry.deleted
            ? null
            : JSON.parse(JSON.stringify(entry));
        }
        return updates;
      });
    },
    [sync],
  );
  const past = (day: string) => {
    const key = dateKey(parseDate(day));
    if (key > dateKey(new Date()))
      throw new Error('Future days are view-only.');
    return key;
  };
  const saveRange = useCallback(
    (
      kind: CycleKind | null,
      start: string,
      end: string,
      observation?: CycleObservation,
    ) => {
      past(start);
      past(end);
      return commit((p) =>
        applyLoggedRange(p, kind, start, end, dateKey(new Date()), observation),
      );
    },
    [commit],
  );
  const saveJournal = useCallback(
    (day: string, entry: JournalEntry) => {
      const key = past(day);
      return commit((p) => ({ ...p, journal: { ...p.journal, [key]: entry } }));
    },
    [commit],
  );
  const saveDay = useCallback(
    (
      day: string,
      kind: CycleKind | null,
      entry: JournalEntry,
      confirmed = true,
      observation?: CycleObservation,
    ) => {
      const key = past(day);
      return commit((p) => {
        const next = applyLoggedRange(
          p,
          kind,
          key,
          key,
          dateKey(new Date()),
          observation,
        );
        if (kind && !confirmed)
          next.pendingDays = { ...next.pendingDays, [key]: true };
        return { ...next, journal: { ...p.journal, [key]: entry } };
      });
    },
    [commit],
  );
  const saveReflection = useCallback(
    (day: string, entry: ReflectionEntry) => {
      const key = past(day);
      return commit((p) => ({
        ...p,
        reflections: { ...p.reflections, [key]: entry },
      }));
    },
    [commit],
  );
  const saveDiary = useCallback(
    (day: string, entry: string, style?: DiaryStyle) => {
      const key = past(day);
      return commit((p) => ({
        ...p,
        diary: { ...p.diary, [key]: entry },
        ...(style ? { diaryStyles: { ...p.diaryStyles, [key]: style } } : {}),
      }));
    },
    [commit],
  );
  const saveCycleSettings = useCallback(
    async (answers: CycleOnboarding) => {
      await sync.write({ settings: JSON.parse(JSON.stringify(answers)) });
    },
    [sync],
  );
  const saveOnboarding = useCallback(
    async (answers: CycleOnboarding) => {
      await sync.write((current) => {
        const before = cycleFromStore(current);
        let next = before;
        if (answers.lastPeriodStart)
          next = applyLoggedRange(
            next,
            'menstrual',
            answers.lastPeriodStart,
            answers.lastPeriodStart,
            dateKey(new Date()),
          );
        if (answers.lastOvulation)
          next = applyLoggedRange(
            next,
            'ovulation',
            answers.lastOvulation,
            answers.lastOvulation,
            dateKey(new Date()),
          );
        const updates: Record<string, Record<string, unknown>> = {
          settings: JSON.parse(JSON.stringify(answers)),
        };
        for (const date of changedDates(before, next))
          updates['day:' + date] = JSON.parse(
            JSON.stringify(entryForDay(next, date)),
          );
        return updates;
      });
    },
    [sync],
  );
  const resetCycleData = useCallback(
    async (from: string | null, through = dateKey(new Date())) => {
      await sync.reset(
        from ? { scope: 'from', from, through } : { scope: 'all' },
      );
    },
    [sync],
  );
  const syncStatus =
    sync.status === 'synced'
      ? 'saved'
      : sync.status === 'syncing'
        ? 'syncing'
        : 'pending';
  return {
    data,
    onboarding,
    syncStatus,
    syncNow: sync.retry,
    resetCycleData,
    saveOnboarding,
    saveCycleSettings,
    saveDiary,
    saveReflection,
    ready: !!store,
    error: !store ? sync.error || null : null,
    retry: sync.retry,
    saveRange,
    saveJournal,
    saveDay,
  };
}
const CycleContext = createContext<ReturnType<typeof useCycleState> | null>(
  null,
);
export function CycleDataProvider({ children }: PropsWithChildren) {
  const value = useCycleState();
  return (
    <CycleContext.Provider value={value}>{children}</CycleContext.Provider>
  );
}
export function useCycleData() {
  const value = useContext(CycleContext);
  if (!value) throw new Error('useCycleData requires CycleDataProvider');
  return value;
}
