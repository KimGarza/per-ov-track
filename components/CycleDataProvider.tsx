import {
  createContext,
  useContext,
  useMemo,
  useCallback,
  type PropsWithChildren,
} from "react";
import { applyMenstrualStartToPregnancy, confirmedMenstrualPregnancyEnding } from "@/utils/cycleAnchors";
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
  otherSymptoms,
  type CycleObservation,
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
              o?.kind === "menstrual" && o.periodPosition === "start" && o.bleedingType !== "spotting" &&
              (previous?.kind !== "menstrual" || previous.periodPosition !== "start" || before.pendingDays?.[day])) {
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
      pregnancyConsent?: string,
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
          !observation.unexpected
        ) {
          for (const date of Object.keys(next.days).filter(
            (d) => d >= start && d <= end,
          ))
            next.observations![date] = {
              ...observation,
              bleedingType: observation.bleedingType ?? "period",
              periodStart: start,
              periodEnd: date === end ? true : undefined,
              periodPosition:
                date === start ? "start" : date === end ? "end" : "ongoing",
            };
        }
        return next;
      }, settings => kind === "menstrual" && observation?.kind === "menstrual" && observation.bleedingType !== "spotting"
        ? confirmedMenstrualPregnancyEnding(settings, start, pregnancyConsent) : {});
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
      earlierBleeding?: string,
      pregnancyConsent?: string,
      checkInSettings?: (settings: CycleOnboarding) => Partial<CycleOnboarding>,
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
                    date === replacesStart ? (old.periodEnd ? "end" : "unknown") : old.periodPosition,
                  periodStart: date >= key ? key : undefined,
                  anchorDecision: date < key ? "related" : old.anchorDecision,
                };
            source = { ...p, observations };
          }
          if (earlierBleeding && kind === "menstrual" && earlierBleeding < key) {
            const amount = otherSymptoms(source.observations?.[earlierBleeding]).bleeding;
            if (!source.days[earlierBleeding] && amount && !otherSymptoms(source.observations?.[earlierBleeding]).discharge) {
              source = applyLoggedRange(source, "menstrual", earlierBleeding, earlierBleeding, dateKey(new Date()), {
                kind: "menstrual", flow: (["spotting", "light", "normal", "heavy"] as const)[amount - 1],
                bleedingType: amount === 1 ? "spotting" : "period", periodPosition: "start", periodStart: earlierBleeding,
              });
            } else throw new Error("Earlier bleeding was changed. Review this check-in.");
          }
          let next = applyLoggedRange(
            source,
            kind,
            key,
            key,
            dateKey(new Date()),
            observation?.kind === "menstrual" && replacesStart && observation.periodPosition === "start"
              ? { ...observation, anchorDecision: "confirmed" } : observation,
          );
          if (p.days[key] === "menstrual" && (kind !== "menstrual" ||
              (p.observations?.[key]?.kind === "menstrual" && (p.observations[key] as Extract<CycleObservation, { kind: "menstrual" }>).periodPosition === "start" &&
                !(observation?.kind === "menstrual" && observation.periodPosition === "start")))) {
            const observations = { ...next.observations };
            for (const [date, old] of Object.entries(observations))
              if (old.kind === "menstrual" && old.periodStart === key) observations[date] = { ...old, periodStart: undefined };
            next = { ...next, observations };
          }
          if (kind && !confirmed)
            next.pendingDays = { ...next.pendingDays, [key]: true };
          return { ...next, journal: { ...p.journal, [key]: entry } };
        },
        (settings, before) => {
          const patch = checkInSettings?.(settings);
          const updated = { ...settings, ...patch };
          const ending = kind === "menstrual" && confirmed && observation?.kind === "menstrual" &&
            observation.bleedingType !== "spotting" && observation.flow !== "spotting" &&
            (pregnancyConsent || before.days[key] !== "menstrual" || before.pendingDays?.[key])
            ? confirmedMenstrualPregnancyEnding(updated, key, pregnancyConsent) : {};
          return {
            ...patch,
            ...ending,
            ...(replacesStart && updated.lastPeriodStart === replacesStart ? { lastPeriodStart: undefined, lastPeriodApproximate: undefined } : {}),
            ...(!kind && before.days[key] ? { predictionExclusions: addPredictionExclusion(updated, { from: key, through: key, kind: before.days[key] }) } : {}),
          };
        },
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
  const changeTrackingSettings = useCallback(async (change: (settings: CycleOnboarding, data: CycleData) => Partial<CycleOnboarding>) => {
    await sync.write(current => {
      const settings = { ...defaultOnboarding(), ...visible(current, "settings") } as CycleOnboarding;
      return { settings: JSON.parse(JSON.stringify({ ...settings, ...change(settings, cycleFromStore(current)) })) };
    });
  }, [sync]);
  const removeCycleMark = useCallback((dates: string[]) => commit(p => {
    let next = p;
    for (const day of dates) {
      past(day);
      next = applyLoggedRange(next, null, day, day, dateKey(new Date()));
    }
    const observations = { ...next.observations };
    for (const [date, o] of Object.entries(observations))
      if (o.kind === "menstrual" && o.periodStart && dates.includes(o.periodStart)) observations[date] = { ...o, periodStart: undefined };
    return { ...next, observations };
  }, settings => {
    let current = settings;
    for (const day of dates) current = { ...current, predictionExclusions: addPredictionExclusion(current, { from: day, through: day }) };
    return { predictionExclusions: current.predictionExclusions };
  }), [commit]);
  const confirmPredictions = useCallback((dates: string[], kind: CycleKind) => commit(p => {
    let next = p;
    for (const day of dates) {
      past(day);
      if (!next.days[day] && !next.observations?.[day]) {
        next = applyLoggedRange(next, kind, day, day, dateKey(new Date()), kind === "menstrual"
          ? { kind, bleedingType: "period", ...(day === dates[0] ? { periodPosition: "start" as const } : {}) } : { kind });
      }
    }
    return next;
  }), [commit]);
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
