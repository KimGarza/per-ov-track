import { loggedDay, useCycleLogWrites } from "@/hooks/useCycleLogWrites";
import { applyPregnancyEndConsent, isRegularFlow, pregnancyEndTarget } from "@/utils/menstrualPregnancySave";
import {
  createContext,
  useContext,
  useMemo,
  useCallback,
  type PropsWithChildren,
} from "react";
import { applyMenstrualStartToPregnancy } from "@/utils/cycleAnchors";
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
  type DiaryStyle,
  type DiaryFormatting,
  type CycleData,
  type CycleKind,
  type JournalEntry,
  type ReflectionEntry,
} from "@/utils/cycle";
import { addPredictionExclusion } from "@/utils/predictionActions";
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
      settingsPatch?: Partial<CycleOnboarding> | ((settings: CycleOnboarding, before: CycleData) => Partial<CycleOnboarding>),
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
        const oldSettings = { ...defaultOnboarding(), ...visible(current, "settings") } as CycleOnboarding;
        const patched = { ...oldSettings, ...(typeof settingsPatch === "function" ? settingsPatch(oldSettings, before) : settingsPatch) };
        for (const day of changedDates(before, next)) {
          const o = next.observations?.[day];
          const previous = before.observations?.[day];
          if (next.days[day] === "menstrual" && !next.pendingDays?.[day] &&
              o?.kind === "menstrual" && o.periodPosition === "start" && isRegularFlow("menstrual", o) &&
              (previous?.kind !== "menstrual" || previous.periodPosition !== "start" || !isRegularFlow(before.days[day], previous) || before.pendingDays?.[day])) {
            Object.assign(patched, applyMenstrualStartToPregnancy(patched, day, before));
          }
          if (patched.lastPeriodStart === day && before.days[day] === "menstrual" &&
              (next.days[day] !== "menstrual" || o?.kind !== "menstrual" || o.periodPosition !== "start")) {
            delete patched.lastPeriodStart; delete patched.lastPeriodApproximate;
          }
          if (patched.lastOvulation === day && before.days[day] === "ovulation" && next.days[day] !== "ovulation") delete patched.lastOvulation;
        }
        if (JSON.stringify(oldSettings) !== JSON.stringify(patched)) updates.settings = JSON.parse(JSON.stringify(patched));
        return updates;
      }, draft);
    },
    [sync],
  );
  const { saveDay, saveRange } = useCycleLogWrites(commit);
  const saveJournal = useCallback(
    (day: string, entry: JournalEntry) => {
      const key = loggedDay(day);
      return commit((p) => ({ ...p, journal: { ...p.journal, [key]: entry } }));
    },
    [commit],
  );
  const saveReflection = useCallback(
    (day: string, entry: ReflectionEntry, draft?: DraftCommit) => {
      const key = loggedDay(day);
      return commit((p) => ({
        ...p,
        reflections: { ...p.reflections, [key]: entry },
      }), undefined, draft);
    },
    [commit],
  );
  const saveContentsStyle = useCallback((day: string, slot: number, changes: Partial<DiaryFormatting>) => {
    const key = loggedDay(day);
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
      const key = loggedDay(day);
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
  const changeTrackingSettings = useCallback(async (change: (settings: CycleOnboarding, data: CycleData) => Partial<CycleOnboarding>) => {
    await sync.write(current => {
      const settings = { ...defaultOnboarding(), ...visible(current, "settings") } as CycleOnboarding;
      return { settings: JSON.parse(JSON.stringify({ ...settings, ...change(settings, cycleFromStore(current)) })) };
    });
  }, [sync]);
  const clearCheckInContent = useCallback((day: string) => commit(previous => {
    loggedDay(day);
    const journal = { ...previous.journal };
    delete journal[day];
    return { ...previous, journal };
  }), [commit]);
  const removeCycleMark = useCallback((dates: string[], options?: { clearContent: boolean }) => commit(p => {
    let next = p;
    for (const day of dates) {
      loggedDay(day);
      next = applyLoggedRange(next, null, day, day, dateKey(new Date()));
    }
    const observations = { ...next.observations };
    for (const [date, o] of Object.entries(observations))
      if (o.kind === "menstrual" && o.periodStart && dates.includes(o.periodStart)) observations[date] = { ...o, periodStart: undefined };
    const journal = { ...next.journal };
    if (options?.clearContent) for (const date of dates) delete journal[date];
    return { ...next, observations, journal };
  }, settings => {
    let current = settings;
    for (const day of dates) current = { ...current, predictionExclusions: addPredictionExclusion(current, { from: day, through: day }) };
    return { predictionExclusions: current.predictionExclusions };
  }), [commit]);
  const confirmPredictions = useCallback((dates: string[], kind: CycleKind, consent?: string) => commit(p => {
    let next = p;
    for (const day of dates) {
      loggedDay(day);
      if (!next.days[day] && !next.observations?.[day]) {
        next = applyLoggedRange(next, kind, day, day, dateKey(new Date()), kind === "menstrual"
          ? { kind, bleedingType: "period", ...(day === dates[0] ? { periodPosition: "start" as const } : {}) } : { kind });
      }
    }
    return next;
  }, (settings, before) => applyPregnancyEndConsent(settings,
    pregnancyEndTarget(settings, before, dates.filter(day => !before.days[day] && !before.observations?.[day]), kind), consent)), [commit]);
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
    async (range: ({ scope: "all" } | { scope: "from"; from: string; through: string } | { scope: "months"; months: string[] }) & { mode?: "all" | "cycle" | "tracking"; pregnancy?: "keep" | "calendar" }) => {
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
    pregnancyConflict: store?.conflicts.settings?.reason === "pregnancy-edit",
    reviewPregnancyConflict: () => sync.resolve("settings", "remote"),
    blockedReviews,
    syncNow: sync.retry,
    resetCycleData,
    saveOnboarding,
    saveCycleSettings,
    patchCycleSettings,
    changeTrackingSettings,
    removeCycleMark,
    clearCheckInContent,
    confirmPredictions,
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
