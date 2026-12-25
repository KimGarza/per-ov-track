import { pregnancyTrackerVisible } from "./cycleAnchors";
import type { CycleData } from "./cycle";
import type { CycleOnboarding, TrackingPause } from "./onboarding";
import { pregnancyStatusEvents } from "./pregnancyEdits";

export type OutcomeTarget = { key: string; report: string; pause: string };

export function recordPregnancyOutcome(settings: CycleOnboarding, effective: CycleOnboarding, data: CycleData, target: OutcomeTarget, outcome: {
  type: "ended" | "postpartum"; day?: string; today: string; estimateDay?: string;
}): Partial<CycleOnboarding> {
  const report = settings.pregnancyReports?.[target.key];
  const active = effective.trackingPauses?.find(pause => !pause.through);
  if (JSON.stringify(report ?? null) !== target.report || JSON.stringify(active ?? null) !== target.pause ||
      active?.reportKey && active.reportKey !== target.key)
    throw new Error("This report changed. Review it before saving the outcome.");
  const { type, today, estimateDay } = outcome;
  const day = outcome.day || today;
  const original = active ?? { from: day, status: "pregnant" as const };
  const interval: TrackingPause = {
    ...original, status: type, outcomeRecordedOn: today,
    confirmedOn: original.confirmedOn && original.confirmedOn <= day ? original.confirmedOn : undefined,
    outcomeDateKnown: !!outcome.day, waitForAnchor: true,
    ...(type === "ended" ? { through: day, returnEstimate: !!estimateDay, returnEstimateDay: estimateDay }
      : { through: undefined, birthDate: outcome.day || undefined }),
  };
  const status = type === "postpartum" ? "birth" : "ended";
  return {
    showPregnancyTracker: pregnancyTrackerVisible(settings, data),
    ...(report ? { pregnancyReports: { ...settings.pregnancyReports, [target.key]: {
      ...report, statusEvents: [...pregnancyStatusEvents(settings, target.key), { day, status }],
      resolved: true, outcome: status, decision: "pregnant",
    } } } : {}),
    trackingPauses: [...(effective.trackingPauses ?? []).filter(item => !!item.through && item.from !== interval.from), interval]
      .sort((a, b) => a.from.localeCompare(b.from)),
    pregnant: false, postpartum: type === "postpartum",
    pregnancyIntent: settings.pregnancyIntent === "pregnant" ? "unsure" : settings.pregnancyIntent,
  };
}


export function pregnancyOutcomeTarget(key: string, settings: CycleOnboarding, pause?: TrackingPause): OutcomeTarget {
  return { key, report: JSON.stringify(settings.pregnancyReports?.[key] ?? null), pause: JSON.stringify(pause ?? null) };
}
