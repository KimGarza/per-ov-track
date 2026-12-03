import { addDays, dateKey, daysBetween, reportedPeriodStarts, type CycleData, type CycleKind, type EstimatedPhase } from './cycle';
import type { CycleOnboarding } from './onboarding';

export const periodStarts = reportedPeriodStarts;
export function cycleTimeline(data: CycleData, config: CycleOnboarding, today: string, month: Date) {
  const predicted: Record<string, CycleKind> = {};
  const phases: Record<string, EstimatedPhase> = {};
  const windows: Record<string, { from: string; through: string }> = {};
  const lutealProgress: Record<string, number> = {};
  const starts = periodStarts(data, today);
  // Setup dates are user reports, not generated predictionStart dates. Preserve old history without inferring starts.
  const candidates = [...starts, ...(config.lastPeriodStart && config.lastPeriodStart <= today ? [config.lastPeriodStart] : [])].sort();
  const anchor = candidates.at(-1);
  const cycleLength = config.cycleLength;
  const periodLength = config.periodLength;
  const mode = config.pregnant || config.pregnancyIntent === 'pregnant' ? 'pregnancy' : config.postpartum || config.breastfeeding ? 'postpartum' : config.contraception === 'hormonal' || config.contraception === 'unknown' || config.contraception === 'stopped' ? 'bleeding' : 'cycle';
  const uncertaintyDays = config.regularity === 'variable' || config.lastPeriodApproximate ? 7 : config.regularity === 'unknown' || config.cycleLengthKnown === false ? 5 : 3;
  const empty = { predicted, phases, windows, lutealProgress, anchor, mode, uncertaintyDays, cycleDay: anchor ? daysBetween(anchor, today) + 1 : null, stale: false };
  if (config.predictionsEnabled === false || mode !== 'cycle' || !Number.isInteger(cycleLength) || cycleLength < 15 || cycleLength > 90 || periodLength < 1 || periodLength > 20) return empty;
  const ovulationReports = Object.keys(data.days).filter(d => d <= today && data.days[d] === 'ovulation' && !data.pendingDays?.[d]).sort();
  const reportedOvulation = [...ovulationReports, ...(config.lastOvulation && config.lastOvulation <= today ? [config.lastOvulation] : [])].sort().at(-1);
  // A suspected ovulation can suggest the next period; it does not fabricate a historical cycle start.
  const firstPeriod = anchor ?? (reportedOvulation ? addDays(reportedOvulation, 14) : undefined);
  if (!firstPeriod) return empty;
  if (daysBetween(reportedOvulation && reportedOvulation > firstPeriod ? reportedOvulation : firstPeriod, today) > cycleLength * 2) return { ...empty, stale: true };
  const first = dateKey(new Date(month.getFullYear(), month.getMonth(), 1));
  const last = dateKey(new Date(month.getFullYear(), month.getMonth() + 1, 0));
  const nextPeriod = anchor && reportedOvulation && reportedOvulation >= anchor ? addDays(reportedOvulation, 14) : addDays(firstPeriod, cycleLength);
  const periodAnchors = anchor ? [anchor, nextPeriod, addDays(nextPeriod, cycleLength)] : [firstPeriod, addDays(firstPeriod, cycleLength), addDays(firstPeriod, cycleLength * 2)];
  if (!anchor && reportedOvulation) {
    for (let i = 1; i < 14; i++) {
      const key = addDays(reportedOvulation, i);
      if (key >= first && key <= last && !data.days[key]) { phases[key] = 'luteal'; lutealProgress[key] = i / 14; }
    }
  }
  for (let offset = 0; offset < periodAnchors.length; offset++) {
    const start = periodAnchors[offset];
    const end = periodAnchors[offset + 1] ?? addDays(start, cycleLength);
    const ovulation = reportedOvulation && reportedOvulation >= start && reportedOvulation < end ? reportedOvulation : addDays(start, (config.ovulationDay ?? cycleLength - 13) - 1);
    const span = daysBetween(start, end);
    if (span < 1 || span > 120) continue;
    for (let i = 0; i < span; i++) {
      const key = addDays(start, i);
      if (key < first || key > last || data.days[key]) continue;
      if (i < periodLength) {
        if (key > today) { predicted[key] = 'menstrual'; windows[key] = { from: addDays(start, -uncertaintyDays), through: addDays(start, uncertaintyDays) }; }
      } else if (key === ovulation) {
        if (key > today) { predicted[key] = 'ovulation'; windows[key] = { from: addDays(ovulation, -uncertaintyDays), through: addDays(ovulation, uncertaintyDays) }; }
      } else {
        phases[key] = key > ovulation ? 'luteal' : 'follicular';
        if (key > ovulation) lutealProgress[key] = Math.min(1, daysBetween(ovulation, key) / Math.max(1, daysBetween(ovulation, end)));
      }
    }
  }
  return empty;
}
