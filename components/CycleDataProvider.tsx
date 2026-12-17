import {
  createContext,
  useContext,
  useMemo,
  useCallback,
  type PropsWithChildren,
} from "react";
import { blockedCalendarReviews, blockedCycleKeys, type DraftCommit, type Store } from "@/src/services/sync/engine";
import { useSync, visible } from "@/src/providers/SyncProvider";
import {
  applyRemote,
  changedDates,
  entryForDay,
  type SyncEntry,
} from "@/src/services/cycleSync";
import {
  applyLoggedRange,
  dateKey,
  emptyCycleData,
  parseDate,
  type CycleObservation,
  type DiaryStyle,
  type DiaryFormatting,
  type CycleData,
  type CycleKind,
  type JournalEntry,
  type ReflectionEntry,
} from "@/utils/cycle";
import { defaultOnboarding, type CycleOnboarding } from "@/utils/onboarding";
function cycleFromStore(store: Store | null) {
  let next: CycleData = {
    ...emptyCycleData(),
    observations: {},
    pendingDays: {},
    diary: {},
    diaryStyles: {},
    reflections: {},
  };
  if (store) {
    const keys = new Set([
      ...Object.keys(store.documents),
      ...store.pending.map((p) => p.key),
      ...Object.keys(store.conflicts),
    ]);
    for (const key of keys)
      if (key.startsWith("day:")) {
        const v = visible(store, key);
        if (v)
          next = applyRemote(
            next,
            { ...v, date: key.slice(4) } as SyncEntry,
            true,
          );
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
        ...(store ? visible(store, "settings") : null),
      }) as CycleOnboarding,
    [store],
  );
  const commit = useCallback(
    async (
      update: (previous: CycleData) => CycleData,
      settingsPatch?: Partial<CycleOnboarding>,
      draft?: DraftCommit,
    ) => {
      await sync.write((current) => {
        const before = cycleFromStore(current),
          next = update(before);
        const updates: Record<string, Record<string, unknown> | null> = {};
        for (const date of changedDates(before, next)) {
          const entry = entryForDay(next, date);
          updates["day:" + date] = entry.deleted
            ? null
            : JSON.parse(JSON.stringify(entry));
        }
        if (settingsPatch)
          updates.settings = {
            ...defaultOnboarding(),
            ...visible(current, "settings"),
            ...settingsPatch,
          };
        return updates;
      }, draft);
    },
    [sync],
  );
  const past = (day: string) => {
    const key = dateKey(parseDate(day));
    if (key > dateKey(new Date()))
      throw new Error("Future days are view-only.");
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
      return commit((p) => {
        const next = applyLoggedRange(
          p,
          kind,
          start,
          end,
          dateKey(new Date()),
          observation,
        );
        if (
          kind === "menstrual" &&
          observation?.kind === "menstrual" &&
          observation.periodPosition === "start" &&
          observation.flow !== "spotting" &&
          !observation.unexpected
        ) {
          for (const date of Object.keys(next.days).filter(
            (d) => d >= start && d <= end,
          ))
            next.observations![date] = {
              ...observation,
              bleedingType: "period",
              periodStart: start,
              periodPosition:
                date === start ? "start" : date === end ? "end" : "ongoing",
            };
        }
        return next;
      });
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
      replacesStart?: string,
      draft?: DraftCommit,
    ) => {
      const key = past(day);
      if (observation?.kind === "menstrual" && observation.periodStart) {
        parseDate(observation.periodStart);
        if (observation.periodStart > key)
          throw new Error(
            "The period start cannot be after this bleeding day.",
          );
      }
      return commit(
        (p) => {
          let source = p;
          if (
            replacesStart &&
            replacesStart !== key &&
            observation?.kind === "menstrual" &&
            observation.periodPosition === "start"
          ) {
            parseDate(replacesStart);
            const observations = { ...p.observations };
            for (const [date, old] of Object.entries(observations))
              if (
                old.kind === "menstrual" &&
                (date === replacesStart || old.periodStart === replacesStart)
              )
                observations[date] = {
                  ...old,
                  periodPosition:
                    date === replacesStart ? "unknown" : old.periodPosition,
                  periodStart: date >= key ? key : undefined,
                };
            source = { ...p, observations };
          }
          const next = applyLoggedRange(
            source,
            kind,
            key,
            key,
            dateKey(new Date()),
            observation,
          );
          if (kind && !confirmed)
            next.pendingDays = { ...next.pendingDays, [key]: true };
          return { ...next, journal: { ...p.journal, [key]: entry } };
        },
        replacesStart ? { lastPeriodStart: key } : undefined,
        draft,
      );
    },
    [commit],
  );
  const saveReflection = useCallback(
    (day: string, entry: ReflectionEntry, draft?: DraftCommit) => {
      const key = past(day);
      return commit((p) => ({
        ...p,
        reflections: { ...p.reflections, [key]: entry },
      }), undefined, draft);
    },
    [commit],
  );
  const saveContentsStyle = useCallback((day: string, slot: number, changes: Partial<DiaryFormatting>) => {
    const key = past(day);
    const defaults: DiaryFormatting = { font: "theme", ink: "text", highlight: "none" };
    return commit(current => {
      const style = current.diaryStyles?.[key];
      const page = slot > 1 ? style?.pages?.[slot] : undefined;
      if (slot > 1 ? !page?.entry && !page?.title : !current.diary?.[key] && !style?.title) return current;
      const contentsStyle = { ...defaults, ...(slot === 1 ? style?.contentsStyle : page?.contentsStyle), ...changes };
      const next = slot === 1 ? { ...defaults, ...style, contentsStyle }
        : { ...defaults, ...style, pages: { ...style?.pages, [slot]: { ...page!, contentsStyle } } };
      return { ...current, diaryStyles: { ...current.diaryStyles, [key]: next } };
    });
  }, [commit]);

  const saveDiary = useCallback(
    (day: string, entry: string, style?: DiaryStyle, draft?: DraftCommit) => {
      const key = past(day);
      return commit((p) => ({
        ...p,
        diary: { ...p.diary, [key]: entry },
        ...(style ? { diaryStyles: { ...p.diaryStyles, [key]: style } } : {}),
      }), undefined, draft);
    },
    [commit],
  );
  const patchCycleSettings = useCallback(
    async (patch: Partial<CycleOnboarding>, draft?: DraftCommit) => {
      await sync.write((current) => ({
        settings: {
          ...defaultOnboarding(),
          ...visible(current, "settings"),
          ...patch,
        },
      }), draft);
    },
    [sync],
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
        if (answers.lastPeriodStart && !answers.lastPeriodApproximate)
          next = applyLoggedRange(
            next,
            "menstrual",
            answers.lastPeriodStart,
            answers.lastPeriodStart,
            dateKey(new Date()),
            {
              kind: "menstrual",
              bleedingType: "period",
              periodPosition: "start",
              periodStart: answers.lastPeriodStart,
            },
          );
        const updates: Record<string, Record<string, unknown>> = {
          settings: JSON.parse(JSON.stringify(answers)),
        };
        for (const date of changedDates(before, next))
          updates["day:" + date] = JSON.parse(
            JSON.stringify(entryForDay(next, date)),
          );
        return updates;
      });
    },
    [sync],
  );
  const resetCycleData = useCallback(
    async (range: ({ scope: "all" } | { scope: "from"; from: string; through: string } | { scope: "months"; months: string[] }) & { mode?: "all" | "cycle" }) => {
      await sync.reset(range);
    },
    [sync],
  );
  const blockedChanges = useMemo(() => store ? blockedCycleKeys(store) : [], [store]);
  const blockedReviews = useMemo(() => store ? blockedCalendarReviews(store) : [], [store]);
  const syncStatus = sync.status === "synced" ? "saved" : sync.status;
  return {
    data,
    onboarding,
    syncStatus,
    blockedChanges,
    blockedReviews,
    syncNow: sync.retry,
    resetCycleData,
    saveOnboarding,
    saveCycleSettings,
    patchCycleSettings,
    saveDiary,
    saveContentsStyle,
    saveReflection,
    ready:
      !!store &&
      (!!store.hydrated ||
        store.pending.some(
          (p) => p.key === "settings" || p.key.startsWith("day:"),
        ) ||
        Object.keys(store.documents).some(
          (key) => key === "settings" || key.startsWith("day:"),
        )),
    error: sync.error || null,
    cloudChecked: !!store?.hydrated,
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
  if (!value) throw new Error("useCycleData requires CycleDataProvider");
  return value;
}
