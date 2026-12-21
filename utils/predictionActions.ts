import { addDays, parseDate, type CycleData, type CycleKind } from "./cycle";
import { cycleSchedule, cycleTimeline } from "./cycleModel";
import type { CycleOnboarding, PredictionExclusion } from "./onboarding";

// Stable across relaunch and devices; does not store the underlying observations twice.
export function predictionRevision(data: CycleData, config: CycleOnboarding): string {
  const ordered = (o: Record<string, unknown>) => Object.entries(o).sort(([a], [b]) => a.localeCompare(b));
  const text = JSON.stringify([ordered(data.days), ordered(data.observations ?? {}), ordered(data.pendingDays ?? {}),
    config.cycleLength, config.periodLength, config.ovulationDay, config.predictionsEnabled, config.lastPeriodStart,
    config.lastOvulation, config.regularity, config.lastPeriodApproximate, config.contraception,
    config.pregnant, config.postpartum, config.breastfeeding, config.trackingPauses, config.predictionExclusions ?? []]);
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16);
}

export function addPredictionExclusion(config: CycleOnboarding, exclusion: PredictionExclusion) {
  const items = [...(config.predictionExclusions ?? []), exclusion].sort((a,b) => (a.kind ?? "").localeCompare(b.kind ?? "") || a.from.localeCompare(b.from));
  const merged: PredictionExclusion[] = [];
  for (const item of items) {
    const last = merged.at(-1);
    if (last && last.kind === item.kind && item.from <= addDays(last.through, 1)) {
      if (item.through > last.through) last.through = item.through;
    } else merged.push({ ...item });
  }
  if (merged.length > 500) throw new Error("Too many separate prediction exclusions. Update predicted cycles to reset them.");
  return merged;
}

export function predictedEpisode(data: CycleData, config: CycleOnboarding, today: string, day: string, kind: CycleKind) {
  const schedule = cycleSchedule(data, config, today);
  const marker = (d: string) => cycleTimeline(data, config, today, parseDate(d), schedule).predicted[d] === kind;
  let from = day, through = day;
  while (marker(addDays(from, -1))) from = addDays(from, -1);
  while (marker(addDays(through, 1))) through = addDays(through, 1);
  const range = schedule.ranges.find(r => r.start <= day && r.through >= day);
  // A whole predicted cycle removes estimated phase and events over the period-to-period range.
  return { from, through, cycleFrom: range?.start ?? from, cycleThrough: range?.through ?? through };
}
