import {
  addDays, dateKey, daysBetween, parseDate, reportedPeriodStarts, otherSymptoms,
  type CycleData, type CycleKind, type EstimatedPhase,
} from "./cycle";
import type { CycleOnboarding } from "./onboarding";

export const periodStarts = reportedPeriodStarts;
export function cycleContext(data: CycleData, config: CycleOnboarding, today: string) {
  const starts = [...new Set([
    ...periodStarts(data, today),
    ...(config.lastPeriodStart && config.lastPeriodStart <= today ? [config.lastPeriodStart] : []),
  ])].sort();
  const ovulations = [...new Set([
    ...Object.keys(data.days).filter(d => d <= today && data.days[d] === "ovulation" && !data.pendingDays?.[d]),
    ...(config.lastOvulation && config.lastOvulation <= today ? [config.lastOvulation] : []),
  ])].sort();
  return { starts, ovulations, start: starts.at(-1), ovulation: ovulations.at(-1) };
}

export function recentCycleDay(data: CycleData, config: CycleOnboarding, day: string, today: string) {
  if (day > today) return false;
  const { start } = cycleContext(data, config, today);
  return day >= (start && daysBetween(start, today) <= config.cycleLength * 2 ? start : addDays(today, -6));
}

// Fixed account-relative history, not a rolling window. Preserve older existing entries.
export function calendarHistoryStart(createdAt: string | undefined, data: CycleData, today: string) {
  const created = createdAt && /^\d{4}-\d{2}-\d{2}/.test(createdAt) && Number.isFinite(Date.parse(createdAt)) ? createdAt.slice(0, 10) : today;
  const date = parseDate(created);
  const floor = dateKey(new Date(date.getFullYear() - 1, date.getMonth(), 1));
  const earliest = Object.keys({ ...data.days, ...data.observations, ...data.journal, ...data.diary, ...data.reflections })
    .sort()[0];
  return earliest && earliest < floor ? earliest.slice(0, 7) + "-01" : floor;
}

export function forecastEnd(today: string) {
  const date = parseDate(today);
  return dateKey(new Date(date.getFullYear(), date.getMonth() + 7, 0));
}

type Anchor = { day: string; kind: CycleKind; recorded: boolean };
type CycleRange = {
  anchor: string; start: string; through: string; recorded: boolean; expected: boolean;
  previous?: string; next?: string; estimatedStart?: string; forecastSettings: CycleOnboarding;
};

export function cycleSchedule(data: CycleData, config: CycleOnboarding, today: string) {
  const context = cycleContext(data, config, today);
  const { starts, ovulations } = context;
  const horizon = forecastEnd(today);
  const cycleLength = config.cycleLength, periodLength = config.periodLength;
  const mode = config.pregnant || config.pregnancyIntent === "pregnant" ? "pregnancy"
    : config.postpartum || config.breastfeeding ? "postpartum"
    : ["hormonal", "unknown", "stopped"].includes(config.contraception ?? "") ? "bleeding" : "cycle";
  const uncertaintyDays = config.regularity === "variable" || config.lastPeriodApproximate ? 7
    : config.regularity === "unknown" || config.cycleLengthKnown === false ? 5 : 3;
  const enabled = config.predictionsEnabled !== false && mode === "cycle"
    && Number.isInteger(cycleLength) && cycleLength >= 15 && cycleLength <= 90
    && Number.isInteger(periodLength) && periodLength >= 1 && periodLength <= 20 && periodLength < cycleLength;
  const defaultOvulation = Math.min(cycleLength, Math.max(periodLength + 1, cycleLength - 13));
  const ovulationOffset = Math.max(periodLength, Math.min(cycleLength - 1, (Number.isInteger(config.ovulationDay) ? config.ovulationDay! : defaultOvulation) - 1));
  const lutealDays = cycleLength - ovulationOffset;
  const recorded: Anchor[] = [
    ...starts.map(day => ({ day, kind: "menstrual" as const, recorded: true })),
    ...ovulations.filter(day => !starts.includes(day)).map(day => ({ day, kind: "ovulation" as const, recorded: true })),
  ].sort((a, b) => a.day.localeCompare(b.day));
  const first = recorded[0], latest = recorded.at(-1);
  const stale = !!latest && daysBetween(latest.day, today) > cycleLength * 2;
  const events: Anchor[] = [];
  for (let i = 0; i < recorded.length; i++) {
    const anchor = recorded[i], next = recorded[i + 1];
    events.push(anchor);
    if (!enabled) continue;
    // Only project forwards from an explicitly reported event. A newer report
    // realigns subsequent estimates; it is never used to backfill preceding dates.
    let previous = anchor;
    for (;;) {
      const day = addDays(previous.day, previous.kind === "menstrual" ? ovulationOffset : lutealDays);
      if (day > horizon || (next && day >= next.day)) break;
      const kind: CycleKind = previous.kind === "menstrual" ? "ovulation" : "menstrual";
      // Do not create a competing estimated start immediately before a real one.
      if (next?.kind === kind && daysBetween(day, next.day) <= uncertaintyDays) break;
      const estimate: Anchor = { day, kind, recorded: false };
      events.push(estimate);
      previous = estimate;
    }
  }

  // Keep the display's anchor type stable: first reported menstruation or ovulation.
  // This changes presentation only; menstrual/ovulation timing still follows settings.
  const boundaries = first ? events.filter(e => e.kind === first.kind) : [];
  const ranges: CycleRange[] = boundaries.map((event, i) => {
    let start = event.day;
    if (event.recorded) {
      for (let offset = 1; offset <= 3; offset++) {
        const day = addDays(event.day, -offset);
        if (i > 0 && day <= boundaries[i - 1].day) break;
        if (recorded.some(a => a.day === day)) break;
        const observation = data.observations?.[day];
        if (!data.pendingDays?.[day] && (otherSymptoms(observation).bleeding
          || (observation?.kind === "menstrual" && (observation.unexpected || observation.flow === "spotting"
            || observation.bleedingType === "spotting" || observation.bleedingType === "other" || observation.bleedingType === "unsure")))) start = day;
      }
    }
    return { anchor: event.day, start, through: event.day, recorded: event.recorded,
      expected: !event.recorded, forecastSettings: config };
  });
  for (let i = 0; i < ranges.length; i++) {
    const range = ranges[i], next = ranges[i + 1];
    // No synthetic entry is written, even when an estimate falls in a missed month.
    range.through = next ? addDays(next.start, -1) : enabled ? horizon : today;
    range.previous = ranges[i - 1]?.start;
    range.next = next?.start;
    range.expected ||= !!next && !next.recorded || !next && enabled;
  }
  if (!ranges.length) {
    const firstLog = Object.keys({ ...data.days, ...data.observations, ...data.journal }).sort()
      .find(day => day <= today && !data.pendingDays?.[day]);
    if (firstLog) ranges.push({ anchor: firstLog, start: firstLog, through: today, recorded: false,
      expected: false, estimatedStart: firstLog, forecastSettings: config });
  }
  return { context, first, latest, events, ranges, enabled, mode, uncertaintyDays, stale, horizon, periodLength };
}

export function cycleTimeline(data: CycleData, config: CycleOnboarding, today: string, month: Date,
  schedule = cycleSchedule(data, config, today)) {
  const predicted: Record<string, CycleKind> = {}, phases: Record<string, EstimatedPhase> = {},
    windows: Record<string, { from: string; through: string }> = {}, lutealProgress: Record<string, number> = {};
  const { context, first: reference, events, enabled, mode, uncertaintyDays, stale, periodLength, horizon } = schedule;
  const anchor = context.start;
  const first = dateKey(new Date(month.getFullYear(), month.getMonth(), 1));
  const last = dateKey(new Date(month.getFullYear(), month.getMonth() + 1, 0));
  const projectedStarts = events.filter(e => !e.recorded && e.kind === "menstrual" && e.day >= first && e.day <= last).map(e => e.day);
  const nextPeriodStart = events.find(e => !e.recorded && e.kind === "menstrual" && e.day > today)?.day;
  const result = { predicted, phases, windows, lutealProgress, anchor, mode, uncertaintyDays,
    cycleDay: anchor ? daysBetween(anchor, today) + 1 : null, stale, projectedStarts, nextPeriodStart,
    reference: reference?.day };
  if (!enabled || !reference || first > horizon || last < reference.day) return result;
  for (let i = 0; i < events.length; i++) {
    const event = events[i], next = events[i + 1];
    const end = next?.day ?? addDays(horizon, 1);
    // An explicitly logged end is evidence for this period only, not a new
    // prediction anchor and not a change to the user's usual duration.
    const reportedEnd = event.recorded && event.kind === "menstrual"
      ? Object.entries(data.observations ?? {}).filter(([day, observation]) =>
          day >= event.day && day <= today && day < end && daysBetween(event.day, day) <= 20 && !data.pendingDays?.[day]
          && observation.kind === "menstrual" && observation.periodPosition === "end"
          && !observation.unexpected && (!observation.periodStart || observation.periodStart === event.day))
          .map(([day]) => day).sort()[0]
      : undefined;
    if (end <= first || event.day > last) continue;
    const from = event.day > first ? event.day : first;
    const through = addDays(end, -1) < last ? addDays(end, -1) : last;
    for (let day = from; day <= through; day = addDays(day, 1)) {
      if (data.days[day] || day > horizon) continue;
      const observation = data.observations?.[day];
      if (observation?.kind === "menstrual" || otherSymptoms(observation).bleeding) continue;
      const elapsed = daysBetween(event.day, day);
      const kind = event.kind === "menstrual" && (reportedEnd ? day <= reportedEnd : elapsed < periodLength) ? "menstrual"
        : event.kind === "ovulation" && elapsed === 0 ? "ovulation" : undefined;
      if (kind) {
        if (elapsed === 0 && event.recorded) continue;
        predicted[day] = kind;
        windows[day] = { from: addDays(event.day, -uncertaintyDays), through: addDays(event.day, uncertaintyDays) };
      } else {
        phases[day] = event.kind === "ovulation" ? "luteal" : "follicular";
        if (event.kind === "ovulation") lutealProgress[day] = Math.min(1, elapsed / Math.max(1, daysBetween(event.day, end)));
      }
    }
  }
  return result;
}

export function cycleViewRange(data: CycleData, settings: CycleOnboarding, today: string, focus: Date,
  schedule = cycleSchedule(data, settings, today)) {
  const key = dateKey(focus);
  return schedule.ranges.find(range => key >= range.start && key <= range.through) ?? null;
}

export function monthHasCycleData(data: CycleData, schedule: ReturnType<typeof cycleSchedule>, month: Date) {
  const prefix = dateKey(month).slice(0, 7);
  return schedule.context.starts.some(day => day.startsWith(prefix)) || schedule.context.ovulations.some(day => day.startsWith(prefix))
    || Object.keys(data.days).some(day => day.startsWith(prefix) && !data.pendingDays?.[day])
    || Object.entries(data.observations ?? {}).some(([day, observation]) => day.startsWith(prefix) && !!(observation.kind === "menstrual" || otherSymptoms(observation).bleeding))
    || !!(schedule.enabled && schedule.first && schedule.first.day.slice(0, 7) <= prefix && schedule.horizon.slice(0, 7) >= prefix);
}
