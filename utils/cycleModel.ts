import {
  addDays,
  dateKey,
  daysBetween,
  reportedPeriodStarts,
  type CycleData,
  type CycleKind,
  type EstimatedPhase,
} from "./cycle";
import type { CycleOnboarding } from "./onboarding";
export const periodStarts = reportedPeriodStarts;
export function cycleContext(
  data: CycleData,
  config: CycleOnboarding,
  today: string,
) {
  const starts = [
    ...new Set([
      ...periodStarts(data, today),
      ...(config.lastPeriodStart && config.lastPeriodStart <= today
        ? [config.lastPeriodStart]
        : []),
    ]),
  ].sort();
  const ovulations = [
    ...new Set([
      ...Object.keys(data.days).filter(
        (d) =>
          d <= today && data.days[d] === "ovulation" && !data.pendingDays?.[d],
      ),
      ...(config.lastOvulation && config.lastOvulation <= today
        ? [config.lastOvulation]
        : []),
    ]),
  ].sort();
  return {
    starts,
    ovulations,
    start: starts.at(-1),
    ovulation: ovulations.at(-1),
  };
}
export function recentCycleDay(
  data: CycleData,
  config: CycleOnboarding,
  day: string,
  today: string,
) {
  if (day > today) return false;
  const { start } = cycleContext(data, config, today);
  return (
    day >=
    (start && daysBetween(start, today) <= config.cycleLength * 2
      ? start
      : addDays(today, -6))
  );
}
export function cycleTimeline(
  data: CycleData,
  config: CycleOnboarding,
  today: string,
  month: Date,
) {
  const predicted: Record<string, CycleKind> = {},
    phases: Record<string, EstimatedPhase> = {},
    windows: Record<string, { from: string; through: string }> = {},
    lutealProgress: Record<string, number> = {};
  const {
    starts,
    ovulations,
    start: anchor,
    ovulation: latestOvulation,
  } = cycleContext(data, config, today);
  const cycleLength = config.cycleLength,
    periodLength = config.periodLength;
  const mode =
    config.pregnant || config.pregnancyIntent === "pregnant"
      ? "pregnancy"
      : config.postpartum || config.breastfeeding
        ? "postpartum"
        : ["hormonal", "unknown", "stopped"].includes(
              config.contraception ?? "",
            )
          ? "bleeding"
          : "cycle";
  const uncertaintyDays =
    config.regularity === "variable" || config.lastPeriodApproximate
      ? 7
      : config.regularity === "unknown" || config.cycleLengthKnown === false
        ? 5
        : 3;
  const result = {
    predicted,
    phases,
    windows,
    lutealProgress,
    anchor,
    mode,
    uncertaintyDays,
    cycleDay: anchor ? daysBetween(anchor, today) + 1 : null,
    stale: false,
    projectedStarts: [] as string[],
    nextPeriodStart: undefined as string | undefined,
  };
  if (
    config.predictionsEnabled === false ||
    mode !== "cycle" ||
    !Number.isInteger(cycleLength) ||
    cycleLength < 15 ||
    cycleLength > 90 ||
    periodLength < 1 ||
    periodLength > 20 ||
    periodLength >= cycleLength
  )
    return result;
  const reference =
    latestOvulation && (!anchor || latestOvulation > anchor)
      ? latestOvulation
      : anchor;
  result.stale = !!reference && daysBetween(reference, today) > cycleLength * 2;
  const first = dateKey(new Date(month.getFullYear(), month.getMonth(), 1)),
    last = dateKey(new Date(month.getFullYear(), month.getMonth() + 1, 0));
  const futureBase =
    latestOvulation && (!anchor || latestOvulation >= anchor)
      ? addDays(latestOvulation, 14)
      : anchor
        ? addDays(anchor, cycleLength)
        : undefined;
  const anchors = [...starts];
  if (futureBase && !result.stale) {
    const nextIndex = Math.max(0, Math.floor(daysBetween(futureBase, today) / cycleLength) + 1);
    result.nextPeriodStart = addDays(futureBase, nextIndex * cycleLength);
    if (!anchors.includes(futureBase)) anchors.push(futureBase);
    // Include the cycle already in progress at the start of the visible month
    // and the first boundary after it for Cycle view navigation.
    const firstIndex = Math.max(0, Math.floor(daysBetween(futureBase, first) / cycleLength) - 1);
    const lastIndex = Math.max(0, Math.floor(daysBetween(futureBase, last) / cycleLength) + 1);
    for (let i = firstIndex; i <= lastIndex; i++) {
      const start = addDays(futureBase, i * cycleLength);
      result.projectedStarts.push(start);
      if (!anchors.includes(start)) anchors.push(start);
    }
  }
  anchors.sort();
  // A reported ovulation can provide phase context without inventing an earlier start.
  if (!anchor && latestOvulation)
    for (let i = 1; i < 14; i++) {
      const d = addDays(latestOvulation, i);
      if (d >= first && d <= last && !data.days[d]) {
        phases[d] = "luteal";
        lutealProgress[d] = i / 14;
      }
    }
  for (let n = 0; n < anchors.length; n++) {
    const start = anchors[n],
      end = anchors[n + 1] ?? addDays(start, cycleLength),
      span = daysBetween(start, end);
    if (start > last || end <= first || span < 1 || span > 120) continue;
    const reported = ovulations.filter((d) => d >= start && d < end).at(-1);
    const defaultOvulation = Math.min(
      cycleLength,
      Math.max(periodLength + 1, cycleLength - 13),
    );
    const ovulation =
      reported ?? addDays(start, (config.ovulationDay ?? defaultOvulation) - 1);
    for (let i = 0; i < span; i++) {
      const d = addDays(start, i);
      if (d < first || d > last || data.days[d]) continue;
      if (i < periodLength) {
        if (d > today && !result.stale) {
          predicted[d] = "menstrual";
          windows[d] = {
            from: addDays(start, -uncertaintyDays),
            through: addDays(start, uncertaintyDays),
          };
        }
      } else if (d === ovulation) {
        if (d > today && !result.stale) {
          predicted[d] = "ovulation";
          windows[d] = {
            from: addDays(ovulation, -uncertaintyDays),
            through: addDays(ovulation, uncertaintyDays),
          };
        }
      } else {
        phases[d] = d > ovulation ? "luteal" : "follicular";
        if (d > ovulation)
          lutealProgress[d] = Math.min(
            1,
            daysBetween(ovulation, d) /
              Math.max(1, daysBetween(ovulation, end)),
          );
      }
    }
  }
  return result;
}

export function cycleViewRange(data: CycleData, settings: CycleOnboarding, today: string, focus: Date) {
  const key = dateKey(focus);
  const { starts } = cycleContext(data, settings, today);
  const firstLog = [...new Set([
    ...Object.keys(data.days), ...Object.keys(data.observations ?? {}), ...Object.keys(data.journal),
  ])].sort().find(day => day <= today);
  // A first check-in can orient the view without becoming a confirmed period start.
  const estimatedStart = !starts.length && firstLog ? firstLog : undefined;
  const forecastSettings = estimatedStart ? { ...settings, lastPeriodStart: estimatedStart, lastPeriodApproximate: true } : settings;
  const timeline = cycleTimeline(data, forecastSettings, today, focus);
  const boundaries = [...new Set([
    ...starts, ...(estimatedStart ? [estimatedStart] : []),
    ...timeline.projectedStarts.filter(day => day > today),
  ])].sort();
  const start = boundaries.findLast(day => day <= key) ?? boundaries.find(day => day.slice(0, 7) === key.slice(0, 7));
  if (!start) return null;
  const previous = boundaries.findLast(day => day < start);
  const next = boundaries.find(day => day > start);
  const expected = !!next && !starts.includes(next);
  const through = next ? addDays(next, -1) : today > start ? today : start;
  const boundedEnd = daysBetween(start, through) > 120 ? addDays(start, 120) : through;
  return { start, through: boundedEnd, previous, next, expected, estimatedStart, forecastSettings };
}
