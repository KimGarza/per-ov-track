import {
  addDays, dateKey, daysBetween, parseDate, reportedPeriodStarts, otherSymptoms,
  type CycleData, type CycleKind, type EstimatedPhase,
} from "./cycle";
import type { CycleOnboarding } from "./onboarding";
import { pregnancyReturnEstimate, deriveAnchors, effectiveTrackingSettings, predictionSegment, trackingPauses, type CycleAnchor } from "./cycleAnchors";

export const periodStarts = reportedPeriodStarts;
export function cycleContext(data: CycleData, config: CycleOnboarding, today: string) {
  const derived = deriveAnchors(data, effectiveTrackingSettings(data, config, today), today);
  const starts = derived.periods.map(a => a.day), ovulations = derived.ovulations.map(a => a.day);
  return { ...derived, ovulationAnchors: derived.ovulations, starts, ovulations, start: starts.at(-1), ovulation: ovulations.at(-1) };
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

type Anchor = CycleAnchor;
type CycleRange = {
  anchor: string; start: string; through: string; recorded: boolean; expected: boolean;
  previous?: string; next?: string; estimatedStart?: string; forecastSettings: CycleOnboarding;
};

export function cycleSchedule(data: CycleData, config: CycleOnboarding, today: string) {
  config = effectiveTrackingSettings(data, config, today);
  const context = cycleContext(data, config, today);
  const pauses = trackingPauses(config);
  const activePause = pauses.find(p => p.from <= today && !p.through);
  const horizon = forecastEnd(today);
  const cycleLength = config.cycleLength, periodLength = config.periodLength;
  const legacyMode = !pauses.length && (config.pregnant || config.pregnancyIntent === "pregnant") ? "pregnancy"
    : !pauses.length && (config.postpartum || config.breastfeeding) ? "postpartum"
    : ["hormonal", "unknown", "stopped"].includes(config.contraception ?? "") ? "bleeding" : "cycle";
  const mode = activePause?.status === "pending" ? "pending" : activePause?.status === "pregnant" ? "pregnancy"
    : activePause?.status === "postpartum" ? "postpartum" : legacyMode;
  const uncertaintyDays = config.regularity === "variable" || config.lastPeriodApproximate ? 7
    : config.regularity === "unknown" || config.cycleLengthKnown === false ? 5 : 3;
  const settingsValid = config.predictionsEnabled !== false
    && Number.isInteger(cycleLength) && cycleLength >= 15 && cycleLength <= 90
    && Number.isInteger(periodLength) && periodLength >= 1 && periodLength <= 20 && periodLength < cycleLength;
  const enabled = settingsValid && mode === "cycle";
  const recorded: Anchor[] = [...context.periods, ...context.ovulationAnchors].sort((a, b) => a.day.localeCompare(b.day));
  const latestPause = pauses.filter(p => p.through && p.through <= today).at(-1);
  const recoveryEstimate = !activePause && enabled && latestPause?.status === "ended" && latestPause.through &&
    !recorded.some(a => a.kind === "menstrual" && a.day > latestPause.through!) ? pregnancyReturnEstimate(latestPause) : undefined;
  const anchors = [...recorded, ...(recoveryEstimate && recoveryEstimate <= today
    ? [{ day: recoveryEstimate, kind: "menstrual" as const, recorded: false }] : [])].sort((a, b) => a.day.localeCompare(b.day));
  const first = anchors[0], latest = anchors.at(-1);
  const latestPeriod = anchors.findLast(a => a.kind === "menstrual");
  const forecastSource = latestPeriod ?? latest;
  const stale = !!forecastSource && daysBetween(forecastSource.day, today) > cycleLength + uncertaintyDays;
  const currentAnchor = !stale && latest && predictionSegment(latest.day, config) === predictionSegment(today, config)
    ? latest : undefined;
  const currentPeriod = currentAnchor && latestPeriod && predictionSegment(latestPeriod.day, config) === predictionSegment(today, config)
    ? latestPeriod : undefined;
  const events: Anchor[] = [];
  const limitFor = (day: string) => {
    const nextPause = pauses.find(p => p.from > day && p.status !== "resolved");
    return nextPause ? addDays(nextPause.from, -1) : horizon;
  };
  for (let i = 0; i < anchors.length; i++) {
    const anchor = anchors[i], next = anchors[i + 1];
    events.push(anchor);
    if (anchor !== currentAnchor || !enabled) continue;
    const timing = config;
    const c = timing.cycleLength, m = timing.periodLength;
    const defaultOvulation = Math.min(c, Math.max(m + 1, c - 13));
    const offset = Math.max(m, Math.min(c - 1, (Number.isInteger(timing.ovulationDay) ? timing.ovulationDay! : defaultOvulation) - 1));
    let previous = anchor;
    for (;;) {
      const day = addDays(previous.day, previous.kind === "menstrual" ? offset : c - offset);
      if (day > limitFor(anchor.day) || (next && day >= next.day)) break;
      const kind: CycleKind = previous.kind === "menstrual" ? "ovulation" : "menstrual";
      if (kind === "menstrual" && next?.kind === "menstrual" && daysBetween(day, next.day) <= uncertaintyDays) break;
      if (kind === "ovulation" && next?.kind === "ovulation" && daysBetween(day, next.day) <= uncertaintyDays) break;
      const estimate: Anchor = { day, kind, recorded: false, support: anchor.support ?? [anchor.day] };
      events.push(estimate);
      previous = estimate;
    }
  }
  const excluded = (day: string, kind?: CycleKind) => (config.predictionExclusions ?? []).some(x => day >= x.from && day <= x.through && (!x.kind || x.kind === kind));
  const boundaries = events.filter(e => e.kind === "menstrual");
  if (first?.kind === "ovulation") boundaries.unshift(first);
  for (const event of recorded) {
    if (event.kind === "ovulation" && !boundaries.some(b => predictionSegment(b.day, config) === predictionSegment(event.day, config) && b.day <= event.day))
      boundaries.push(event);
  }
  boundaries.sort((a,b) => a.day.localeCompare(b.day));
  const allRanges: CycleRange[] = boundaries.flatMap((event, i) => {
    const next = boundaries[i + 1];
    const cap = limitFor(event.day);
    if (event.recorded && event !== currentPeriod && event !== currentAnchor) {
      const end = event.episodeEnd ?? addDays(event.day, event.kind === "menstrual" ? periodLength - 1 : 0);
      const through = [end, today, cap, ...(next ? [addDays(next.day, -1)] : [])].sort()[0];
      return [{ anchor: event.day, start: event.day, through, recorded: !event.inferred, expected: false, forecastSettings: config }];
    }
    const naturalEnd = addDays(event.day, cycleLength - 1);
    let through = next && next.day <= cap ? addDays(next.day, -1) : settingsValid && legacyMode === "cycle" ? (naturalEnd < cap ? naturalEnd : cap) : (today < cap ? today : cap);
    if (through < event.day) through = event.day;
    // A manually resolved pause can reuse the earlier timing, but the gap
    // itself must never be presented as a continuing cycle.
    const segments: CycleRange[] = [];
    let start = event.day;
    for (const pause of pauses.filter(p => p.from <= through && (!p.through || p.through >= start))) {
      if (pause.from > start) segments.push({ anchor: start, start, through: addDays(pause.from, -1), recorded: event.recorded && !event.inferred, expected: true, forecastSettings: config });
      if (!pause.through) return segments;
      start = addDays(pause.through, 1);
    }
    if (start <= through) segments.push({ anchor: start, start, through, recorded: start === event.day && event.recorded && !event.inferred,
      expected: start !== event.day || !event.recorded || !!event.inferred || !!next && !next.recorded, forecastSettings: config });
    return segments;
  });
  // Explicit onset certainty is separate from evidence that a range has actual history.
  const observed = [...new Set([...Object.keys(data.days), ...Object.keys(data.observations ?? {})])]
    .filter(day => day <= today && !data.pendingDays?.[day]);
  const ranges = allRanges.filter(range => range.recorded
    || recorded.some(event => event.day >= range.start && event.day <= range.through)
    || observed.some(day => day >= range.start && day <= range.through)
    || !(config.predictionExclusions ?? []).some(x => !x.kind && x.from <= range.start && x.through >= range.through));
  for (let i = 0; i < ranges.length; i++) {
    ranges[i].previous = ranges[i - 1]?.start;
    ranges[i].next = ranges[i + 1]?.start;
  }
  if (!ranges.length && !activePause) {
    const firstLog = Object.keys({ ...data.days, ...data.observations, ...data.journal }).sort()
      .find(day => day <= today && !data.pendingDays?.[day]);
    if (firstLog) ranges.push({ anchor: firstLog, start: firstLog, through: today, recorded: false,
      expected: false, estimatedStart: firstLog, forecastSettings: config });
  }
  return { context, first, latest, events, ranges, enabled, mode, uncertaintyDays, stale, horizon, periodLength, limitFor, excluded, recoveryEstimate, settingsValid, today, config, currentAnchor, currentPeriod };
}

export function cycleTimeline(data: CycleData, config: CycleOnboarding, today: string, month: Date,
  schedule = cycleSchedule(data, config, today)) {
  config = schedule.config;
  const predicted: Record<string, CycleKind> = {}, phases: Record<string, EstimatedPhase> = {},
    windows: Record<string, { from: string; through: string }> = {}, lutealProgress: Record<string, number> = {};
  const { context, first: reference, events, enabled, mode, uncertaintyDays, stale, periodLength, horizon, limitFor, excluded, recoveryEstimate, settingsValid } = schedule;
  const anchor = stale ? undefined : context.start;
  const first = dateKey(new Date(month.getFullYear(), month.getMonth(), 1));
  const last = dateKey(new Date(month.getFullYear(), month.getMonth() + 1, 0));
  const projectedStarts = events.filter(e => !e.recorded && e.kind === "menstrual" && predictionSegment(e.day, config) >= 0 && !excluded(e.day, e.kind) && e.day >= first && e.day <= last).map(e => e.day);
  const nextPeriodStart = enabled ? events.find(e => !e.recorded && e.kind === "menstrual" && e.day >= today && predictionSegment(e.day, config) >= 0 && !excluded(e.day, e.kind) && !data.days[e.day] && !data.observations?.[e.day])?.day : undefined;
  const result = { predicted, phases, windows, lutealProgress, anchor, mode, uncertaintyDays,
    cycleDay: anchor ? daysBetween(anchor, today) + 1 : null, stale, projectedStarts, nextPeriodStart,
    reference: reference?.day };
  if (recoveryEstimate && recoveryEstimate >= first && recoveryEstimate <= last && !data.days[recoveryEstimate] && !data.observations?.[recoveryEstimate] && !excluded(recoveryEstimate, "menstrual")) {
    predicted[recoveryEstimate] = "menstrual";
    windows[recoveryEstimate] = { from: recoveryEstimate, through: addDays(recoveryEstimate, 28) };
  }
  if (!settingsValid || !reference || first > horizon || last < reference.day) return result;
  if ((mode !== "cycle" && mode !== "pending" && !trackingPauses(config).length) || ["hormonal", "unknown", "stopped"].includes(config.contraception ?? "")) return result;
  for (let i = 0; i < events.length; i++) {
    const event = events[i], next = events[i + 1];
    const cap = addDays(limitFor(event.day), 1);
    const end = next && next.day < cap ? next.day : cap;
    // An explicitly logged end is evidence for this period only, not a new
    // prediction anchor and not a change to the user's usual duration.
    const reportedEnd = event.recorded && event.kind === "menstrual"
      ? Object.entries(data.observations ?? {}).filter(([day, observation]) =>
          day >= event.day && day <= today && day < end && daysBetween(event.day, day) <= 20 && !data.pendingDays?.[day]
          && observation.kind === "menstrual" && (observation.periodPosition === "end" || observation.periodEnd)
          && !observation.unexpected && (!observation.periodStart || observation.periodStart === event.day || event.support?.includes(observation.periodStart)))
          .map(([day]) => day).sort()[0]
      : undefined;
    if (end <= first || event.day > last) continue;
    const from = event.day > first ? event.day : first;
    const through = addDays(end, -1) < last ? addDays(end, -1) : last;
    for (let day = from; day <= through; day = addDays(day, 1)) {
      const historical = event.recorded && event !== schedule.currentAnchor && event !== schedule.currentPeriod;
      if (data.days[day] || data.observations?.[day] || day > horizon || (historical && day > today) || predictionSegment(day, config) < 0) continue;
      const elapsed = daysBetween(event.day, day);
      const frozenLength = periodLength;
      const kind = event.kind === "menstrual" && (reportedEnd ? day <= reportedEnd : elapsed < frozenLength || !!event.episodeEnd && day <= event.episodeEnd && !!context.bridges[day]) ? "menstrual"
        : event.kind === "ovulation" && elapsed === 0 ? "ovulation" : undefined;
      if (kind) {
        if (elapsed === 0 && event.recorded && !event.inferred || excluded(day, kind)) continue;
        predicted[day] = kind;
        windows[day] = { from: addDays(event.day, -uncertaintyDays), through: addDays(event.day, uncertaintyDays) };
      } else if ((!event.recorded || event === schedule.currentAnchor || event === schedule.currentPeriod) && !excluded(day)) {
        phases[day] = event.kind === "ovulation" ? "luteal" : "follicular";
        if (event.kind === "ovulation") lutealProgress[day] = Math.min(1, elapsed / Math.max(1, daysBetween(event.day, end)));
      }
    }
  }
  for (const day of Object.keys(context.bridges)) {
    if (day >= first && day <= last && predictionSegment(day, config) >= 0 && !data.days[day] && !data.observations?.[day] && !excluded(day, "menstrual")) {
      predicted[day] = "menstrual";
      delete phases[day];
      delete lutealProgress[day];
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
  return Object.keys(schedule.config.pregnancyReports ?? {}).some(day => day.startsWith(prefix)) || schedule.context.starts.some(day => day.startsWith(prefix)) || schedule.context.ovulations.some(day => day.startsWith(prefix))
    || Object.keys(data.days).some(day => day.startsWith(prefix) && !data.pendingDays?.[day])
    || Object.entries(data.observations ?? {}).some(([day, observation]) => day.startsWith(prefix) && !!(observation.kind === "menstrual" || otherSymptoms(observation).bleeding))
    || (() => { const timeline = cycleTimeline(data, schedule.config, schedule.today, month, schedule); return Object.keys(timeline.predicted).length > 0 || Object.keys(timeline.phases).length > 0; })();
}
