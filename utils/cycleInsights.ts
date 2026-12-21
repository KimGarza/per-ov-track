import { effectiveTrackingSettings, predictionSegment } from "./cycleAnchors";
import type { CycleOnboarding } from "./onboarding";
import { daysBetween, reportedPeriodStarts, type CycleData } from "./cycle";

/** Pure, deterministic cycle statistics. Predictions never become observations. */
export type CycleInterval = { start: string; nextStart: string; days: number };
export type CycleInsights = {
  intervals: CycleInterval[];
  cycleLength: number;
  periodLength: number;
  observedPeriodLength: number | null;
  completedCycles: number;
  median: number | null;
  average: number | null;
  recentMedian: number | null;
  trendDays: number;
  variabilityDays: number | null;
  confidence: "default" | "early" | "personalized" | "variable";
  windowDays: number;
  latestStart: string | null;
};
const median = (values: number[]) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export const confirmedPeriodStarts = reportedPeriodStarts;
export function analyzeCycles(
  data: CycleData,
  today: string,
  defaults: Pick<CycleOnboarding, "cycleLength" | "periodLength"> & Partial<CycleOnboarding> = { cycleLength: 28, periodLength: 5 },
): CycleInsights {
  const config = effectiveTrackingSettings(data, { completed: false, ...defaults }, today);
  const starts = confirmedPeriodStarts(data, today).filter(day => predictionSegment(day, config) >= 0);
  const intervals: CycleInterval[] = [];
  for (let i = 1; i < starts.length; i++) {
    const days = daysBetween(starts[i - 1], starts[i]);
    // Gaps outside the supported range are not silently treated as normal cycles.
    if (days >= 15 && days <= 90 && predictionSegment(starts[i - 1], config) === predictionSegment(starts[i], config))
      intervals.push({ start: starts[i - 1], nextStart: starts[i], days });
  }
  const recent = intervals.slice(-6).map((item) => item.days);
  const center = median(recent);
  const average = recent.length
    ? recent.reduce((a, b) => a + b, 0) / recent.length
    : null;
  const latestThree = recent.slice(-3);
  const earlierThree = recent.slice(-6, -3);
  const trend =
    latestThree.length === 3 && earlierThree.length === 3
      ? (median(latestThree) ?? 0) - (median(earlierThree) ?? 0)
      : 0;
  const variability =
    recent.length >= 3 ? Math.max(...recent) - Math.min(...recent) : null;
  const recentMedian = median(latestThree);
  // Small, capped adjustment only when six completed cycles establish a trend.
  const trendAdjustment = recent.length >= 6 ? clamp(trend * 0.25, -1, 1) : 0;
  const cycleLength = clamp(
    Math.round((center ?? defaults.cycleLength) + trendAdjustment),
    15,
    90,
  );
  const lengths = starts
    .map((start) => {
      const end = Object.keys(data.days)
        .filter((day) => {
          const o = data.observations?.[day];
          return (
            day >= start &&
            o?.kind === "menstrual" &&
            (o.periodPosition === "end" || o.periodEnd) &&
            o.periodStart === start &&
            !data.pendingDays?.[day]
          );
        })
        .sort()[0];
      return end ? daysBetween(start, end) + 1 : 0;
    })
    .filter((count) => count >= 1 && count <= 20)
    .slice(-6);
  const periodLength = Math.round(median(lengths) ?? defaults.periodLength);
  const confidence =
    recent.length === 0
      ? "default"
      : recent.length < 3
        ? "early"
        : (variability ?? 0) >= 8
          ? "variable"
          : "personalized";
  const windowDays =
    confidence === "default"
      ? 5
      : confidence === "early"
        ? 4
        : confidence === "variable"
          ? clamp(Math.ceil((variability ?? 8) / 2), 4, 10)
          : clamp(Math.ceil((variability ?? 2) / 2), 2, 5);
  return {
    intervals,
    cycleLength,
    periodLength,
    observedPeriodLength: median(lengths),
    completedCycles: recent.length,
    median: center,
    average,
    recentMedian,
    trendDays: trend,
    variabilityDays: variability,
    confidence,
    windowDays,
    latestStart: starts.at(-1) ?? null,
  };
}
export function predictionAccuracy(predicted: string, actual: string) {
  return daysBetween(predicted, actual); // Positive means the period arrived later than predicted.
}
