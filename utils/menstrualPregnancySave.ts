import { confirmedMenstrualPregnancyEnding, menstrualPregnancyConfirmation } from "./cycleAnchors";
import type { CycleData, CycleKind, CycleObservation } from "./cycle";
import type { CycleOnboarding } from "./onboarding";

export function isRegularFlow(kind: CycleKind | null | undefined, observation?: CycleObservation) {
  return kind === "menstrual" && (observation?.kind !== "menstrual" ||
    (!observation.unexpected && observation.anchorDecision !== "uncertain" && observation.bleedingType !== "spotting" &&
     observation.bleedingType !== "other" && observation.bleedingType !== "unsure" && observation.flow !== "spotting"));
}

export function pregnancyEndTarget(settings: CycleOnboarding, before: CycleData, dates: string[],
  kind: CycleKind | null, observation?: CycleObservation, confirmed = true) {
  if (!confirmed || !isRegularFlow(kind, observation)) return;
  for (const day of [...dates].sort()) {
    if (!before.pendingDays?.[day] && isRegularFlow(before.days[day], before.observations?.[day])) continue;
    const report = menstrualPregnancyConfirmation(settings, day);
    if (report) {
      const pause = settings.trackingPauses?.find(item => item.status === "pregnant" && !item.through);
      return { day, report, consent: JSON.stringify([day, report, pause?.confirmedOn ?? pause?.from]) };
    }
  }
}

export function applyPregnancyEndConsent(settings: CycleOnboarding, target: ReturnType<typeof pregnancyEndTarget>, consent?: string) {
  if (!target && !consent) return {};
  if (!target || target.consent !== consent) throw new Error("Pregnancy tracking changed. Review the entry before saving.");
  return confirmedMenstrualPregnancyEnding(settings, target.day, target.report);
}
