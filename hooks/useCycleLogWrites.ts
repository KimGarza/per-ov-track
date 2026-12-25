import { useCallback } from "react";
import type { DraftCommit } from "@/src/services/sync/engine";
import { applyLoggedRange, dateKey, otherSymptoms, parseDate, rangeDates, type CycleData, type CycleKind, type CycleObservation, type JournalEntry } from "@/utils/cycle";
import { applyPregnancyEndConsent, pregnancyEndTarget } from "@/utils/menstrualPregnancySave";
import type { CycleOnboarding } from "@/utils/onboarding";
import { addPredictionExclusion } from "@/utils/predictionActions";

export type CycleCommit = (
  update: (previous: CycleData) => CycleData,
  settings?: Partial<CycleOnboarding> | ((settings: CycleOnboarding, before: CycleData) => Partial<CycleOnboarding>),
  draft?: DraftCommit,
) => Promise<void>;

export function loggedDay(day: string) {
  const key = dateKey(parseDate(day));
  if (key > dateKey(new Date())) throw new Error("Future days are view-only.");
  return key;
}

export function useCycleLogWrites(commit: CycleCommit) {
  const saveRange = useCallback(
    (
      kind: CycleKind | null,
      start: string,
      end: string,
      observation?: CycleObservation,
      pregnancyConsent?: string,
    ) => {
      loggedDay(start);
      loggedDay(end);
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
      }, (settings, before) => applyPregnancyEndConsent(settings,
        pregnancyEndTarget(settings, before, rangeDates(start, end), kind, observation), pregnancyConsent));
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
      const key = loggedDay(day);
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
          const ending = applyPregnancyEndConsent(updated,
            pregnancyEndTarget(updated, before, [key], kind, observation, confirmed), pregnancyConsent);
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
  return { saveDay, saveRange };
}
