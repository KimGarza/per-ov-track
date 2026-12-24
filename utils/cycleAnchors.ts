import { addDays, daysBetween, reportedPeriodStarts, type CycleData, type CycleKind } from "./cycle";
import type { CycleOnboarding, TrackingPause } from "./onboarding";

export type CycleAnchor = { day: string; kind: CycleKind; recorded: boolean; inferred?: boolean; support?: string[]; episodeEnd?: string };

export function pregnancyReturnEstimate(pause: TrackingPause) {
  if (!pause.returnEstimate || !pause.through) return undefined;
  return pause.returnEstimateDay ?? (pause.outcomeDateKnown ? addDays(pause.through, 28) : undefined);
}

export function trackingPauses(config: CycleOnboarding): TrackingPause[] {
  return [...(config.trackingPauses ?? [])].sort((a, b) => a.from.localeCompare(b.from));
}

export function predictionSegment(day: string, config: CycleOnboarding): number {
  const pauses = trackingPauses(config);
  if (pauses.some(p => day >= p.from && (!p.through || day <= p.through))) return -1;
  return pauses.filter(p => p.through && day > p.through).length;
}

const otherContradiction = (data: CycleData, day: string) => data.observations?.[day]?.kind === "other";

export function deriveAnchors(data: CycleData, config: CycleOnboarding, today: string) {
  const valid = (day: string) => day <= today && !data.pendingDays?.[day] && predictionSegment(day, config) >= 0;
  const explicit = new Set(reportedPeriodStarts(data, today));
  if (config.lastPeriodStart && valid(config.lastPeriodStart) && !otherContradiction(data, config.lastPeriodStart) && data.days[config.lastPeriodStart] !== "ovulation") explicit.add(config.lastPeriodStart);
  const linked = new Map<string, string>();
  for (const [day, o] of Object.entries(data.observations ?? {})) {
    if (valid(day) && o.kind === "menstrual" && !o.unexpected && (o.periodPosition === "end" || o.periodEnd) && o.periodStart && valid(o.periodStart) && o.periodStart <= day && predictionSegment(o.periodStart, config) === predictionSegment(day, config) &&
      daysBetween(o.periodStart, day) <= 20 && (!data.days[o.periodStart] || data.days[o.periodStart] === "menstrual") && !otherContradiction(data, o.periodStart)) {
      linked.set(o.periodStart, day);
    }
  }
  const menstrual = [...new Set([...Object.keys(data.days).filter(day => data.days[day] === "menstrual"), ...explicit, ...linked.keys()])]
    .filter(day => {
      const o = data.observations?.[day];
      return valid(day) && !(o?.kind === "menstrual" && (o.unexpected || o.bleedingType === "other" || o.bleedingType === "unsure"));
    }).sort();
  const periods: CycleAnchor[] = [];
  const bridges: Record<string, string[]> = {};
  const strong = (day: string) => {
    const o = data.observations?.[day];
    return o?.kind === "menstrual" && (o.flow === "normal" || o.flow === "heavy") && o.anchorDecision !== "uncertain";
  };
  const isReportedEnd = (day: string) => {
    const observation = data.observations?.[day];
    return observation?.kind === "menstrual" && !observation.unexpected
      && (observation.periodPosition === "end" || observation.periodEnd);
  };
  const addsBridge = (a: string, b: string, support: string[]) => {
    // A later bleeding observation does not undo a recorded last day.
    if (support.some(d => d <= a && isReportedEnd(d))) return;
    const gap = daysBetween(a, b);
    if (gap < 2 || gap > 9) return;
    for (let i = 1; i < gap; i++) {
      const day = addDays(a, i);
      if (!data.days[day] && !data.observations?.[day]) bridges[day] = [a, b];
    }
  };
  for (let i = 0; i < menstrual.length; i++) {
    const day = menstrual[i], previous = periods.at(-1), next = menstrual[i + 1], o = data.observations?.[day];
    const sameSegment = previous && predictionSegment(previous.day, config) === predictionSegment(day, config);
    const elapsed = sameSegment ? daysBetween(previous.day, day) : Infinity;
    const nextObservation = next ? data.observations?.[next] : undefined;
    const paired = !!next && !(nextObservation?.kind === "menstrual" && nextObservation.anchorDecision === "related") && predictionSegment(next, config) === predictionSegment(day, config) &&
      daysBetween(day, next) <= 2 && (daysBetween(day, next) === 1 || (!data.days[addDays(day, 1)] && !data.observations?.[addDays(day, 1)]));
    const marked = explicit.has(day);
    const linkedEnd = linked.get(day);
    // An adjacent earlier menstrual report is evidence of the same onset unless
    // the user deliberately kept a separate start or linked it to another episode.
    if (marked && previous?.inferred && sameSegment && elapsed <= 2 &&
        !(o?.kind === "menstrual" && o.anchorDecision === "confirmed")) {
      previous.support!.push(day);
      if (!previous.support!.some(d => d < day && isReportedEnd(d))) previous.episodeEnd = day;
      continue;
    }
    if (!marked && sameSegment && (elapsed <= Math.max(9, Math.min(config.periodLength - 1, 19)) || previous.support?.includes(day) || (o?.kind === "menstrual" && (o.periodPosition === "end" || o.periodEnd) && elapsed <= 20 && (!o.periodStart || o.periodStart === previous.day)))) {
      const last = previous.support!.filter(d => d < day).at(-1) ?? previous.day;
      addsBridge(last, day, previous.support ?? [previous.day]);
      if (!previous.support!.includes(day)) previous.support!.push(day);
      if (!previous.support!.some(d => d < day && isReportedEnd(d)) &&
          (!previous.episodeEnd || day > previous.episodeEnd)) previous.episodeEnd = day;
      continue;
    }
    if (!marked && !linkedEnd && o?.kind === "menstrual" && o.anchorDecision === "related") continue;
    if (!marked && !linkedEnd && elapsed <= Math.min(20, Math.max(9, config.cycleLength - 4)) && !strong(day) && !paired) continue;
    if (!marked && !linkedEnd && o?.kind === "menstrual" && o.anchorDecision === "uncertain" && !paired) continue;
    if (!marked && o?.kind === "menstrual" && o.periodPosition === "ongoing" && o.periodStart && o.periodStart < day) continue;
    const anchor: CycleAnchor = { day, kind: "menstrual", recorded: true, inferred: !marked, support: linkedEnd && linkedEnd !== day ? [day, linkedEnd] : [day], episodeEnd: linkedEnd ?? day };
    periods.push(anchor);
  }
  const wait = trackingPauses(config).filter(p => p.through && p.waitForAnchor).at(-1);
  const eligibleOvulation = (day: string) => {
    if (!wait?.through || day <= wait.through) return true;
    const estimate = pregnancyReturnEstimate(wait);
    return (!!estimate && day >= estimate) ||
      periods.some(period => period.day > wait.through! && period.day <= day);
  };
  const ovulationDates = [...new Set([...Object.keys(data.days).filter(day => data.days[day] === "ovulation"),
    ...(config.lastOvulation && !otherContradiction(data, config.lastOvulation) && data.days[config.lastOvulation] !== "menstrual" ? [config.lastOvulation] : [])])].filter(day => valid(day) && eligibleOvulation(day)).sort();
  const groups: string[][] = [];
  for (const day of ovulationDates) {
    const current = groups.at(-1);
    if (current && daysBetween(current[0], day) <= 7 && predictionSegment(current[0], config) === predictionSegment(day, config)
        && !periods.some(p => p.day > current[0] && p.day <= day)) current.push(day);
    else groups.push([day]);
  }
  const ovulations: CycleAnchor[] = groups.flatMap(group => {
    const supported = group.filter(day => {
      const o = data.observations?.[day];
      return o?.kind !== "ovulation" || o.anchorDecision !== "related" && (o.anchorDecision !== "uncertain" || group.length > 1);
    });
    const stretchy = supported.filter(day => {
      const o = data.observations?.[day];
      return o?.kind === "ovulation" && o.mucus === "stretchy";
    });
    // Conflicting adjacent reports are preserved. Bleeding spanning a suspected
    // ovulation is not automatically displaced by a weaker ovulation indication.
    const usable = supported.filter(d => !periods.some(p => p.day < d && !!p.episodeEnd && d <= p.episodeEnd));
    const day = stretchy.at(-1) ?? usable.at(-1);
    return day && !periods.some(p => p.day === day) ? [{ day, kind: "ovulation", recorded: true, support: group }] : [];
  });
  return { periods, ovulations, bridges };
}

export function resumePregnancyPause(config: CycleOnboarding, day: string, reuseLastCycle = false): Partial<CycleOnboarding> {
  const open = trackingPauses(config).find(p => !p.through && p.from <= day && (p.status === "pending" || p.status === "pregnant"));
  const legacy = !config.trackingPauses?.length && (config.pregnant || config.pregnancyIntent === "pregnant");
  if (!open && !legacy) return {};
  const through = addDays(day, -1);
  const previous = (config.trackingPauses ?? []).filter(p => p !== open);
  if (open && through >= open.from) {
    previous.push({ ...open, through, status: reuseLastCycle ? "resolved" : "ended",
      waitForAnchor: !reuseLastCycle, returnEstimate: false, outcomeDateKnown: false,
      confirmedOn: open.confirmedOn && open.confirmedOn <= through ? open.confirmedOn : undefined });
  }
  const reportKey = open?.reportKey ?? open?.confirmedOn ?? open?.from;
  const report = reportKey ? config.pregnancyReports?.[reportKey] : undefined;
  return { trackingPauses: previous, pregnant: false,
    ...(open?.status === "pregnant" && reportKey && report ? {
      pregnancyReports: { ...config.pregnancyReports, [reportKey]: { ...report, resolved: true, statusBreaks: [...new Set([...(report.statusBreaks ?? []), day])], outcome: "cycleResumed" as const } },
    } : {}),
    ...(config.pregnancyIntent === "pregnant" ? { pregnancyIntent: "unsure" as const } : {}) };
}

export function pregnancyTrackerVisible(settings: CycleOnboarding, data: CycleData) {
  if (settings.showPregnancyTracker !== undefined) return settings.showPregnancyTracker;
  const latest = settings.trackingPauses?.at(-1);
  return Boolean(settings.alwaysShowPregnancy || settings.pregnant || settings.postpartum ||
    settings.pregnancyIntent === "pregnant" || (latest && !latest.through) ||
    (latest?.status === "ended" && latest.outcomeDateKnown && latest.through &&
      !Object.entries(data.observations ?? {}).some(([day, value]) =>
        day > latest.through! && value.kind === "menstrual" && value.periodPosition === "start")) ||
    Object.values(settings.pregnancyReports ?? {}).some(report => !report.resolved));
}

export function applyMenstrualStartToPregnancy(settings: CycleOnboarding, day: string, before: CycleData): Partial<CycleOnboarding> {
  const pauses = trackingPauses(settings);
  const open = pauses.find(pause => !pause.through);
  if (open?.status === "pregnant" ||
      (!pauses.length && (settings.pregnant || settings.postpartum || settings.pregnancyIntent === "pregnant"))) return {};
  const reports = { ...settings.pregnancyReports };
  const closed = Object.entries(reports).filter(([key, report]) =>
    !report.resolved && report.decision !== "pregnant" && day > key &&
    (report.tests ?? []).every(test => test.day < day) &&
    (report.lateDays ?? []).every(lateDay => lateDay < day));
  const latest = pauses.at(-1);
  const outcomeDay = latest?.status === "postpartum"
    ? latest.birthDate ?? latest.outcomeRecordedOn
    : latest?.status === "ended" && (latest.outcomeRecordedOn || latest.outcomeDateKnown) ? latest.through : undefined;
  const afterEnding = outcomeDay && day > outcomeDay &&
    !Object.entries(before.observations ?? {}).some(([date, value]) => date > outcomeDay &&
      value.kind === "menstrual" && value.periodPosition === "start" && value.bleedingType !== "spotting" && !before.pendingDays?.[date]);
  if (open?.status === "postpartum" && !afterEnding) return {};
  if (!closed.length && !afterEnding && !(open?.status === "pending" && day > open.from)) return {};
  for (const [key, report] of closed) reports[key] = { ...report, resolved: true, statusBreaks: [...new Set([...(report.statusBreaks ?? []), day])], outcome: "cycleResumed" };
  const resumed = open?.status === "pending" && day > open.from ? resumePregnancyPause(settings, day) : {};
  return {
    ...resumed,
    ...(afterEnding && open?.status === "postpartum" ? {
      trackingPauses: pauses.map(pause => pause === open
        ? { ...pause, status: "ended" as const, through: addDays(day, -1), waitForAnchor: true }
        : pause),
      postpartum: false, breastfeeding: false,
    } : {}),
    ...(closed.length ? { pregnancyReports: reports } : {}),
    showPregnancyTracker: false,
  };
}

export function effectiveTrackingSettings(_data: CycleData, config: CycleOnboarding, _today: string): CycleOnboarding {
  return config;
}

export function isAtypicalEntry(data: CycleData, config: CycleOnboarding, day: string, kind: CycleKind) {
  const effective = effectiveTrackingSettings(data, config, addDays(day, -1));
  const { periods, ovulations } = deriveAnchors(data, effective, addDays(day, -1));
  if (predictionSegment(day, effective) < 0) return undefined;
  const last = [...periods, ...ovulations].filter(a => predictionSegment(a.day, effective) === predictionSegment(day, effective))
    .sort((a, b) => a.day.localeCompare(b.day)).at(-1);
  const same = (kind === "menstrual" ? periods : ovulations).filter(a => predictionSegment(a.day, effective) === predictionSegment(day, effective)).at(-1);
  if (same) {
    const elapsed = daysBetween(same.day, day);
    if (kind === "menstrual" ? elapsed >= 10 && elapsed <= Math.min(20, Math.max(9, config.cycleLength - 4)) : elapsed <= 7) return same;
  }
  return last && last.kind !== kind && daysBetween(last.day, day) <= 7 ? last : undefined;
}

/** A confirmation applies to the pregnancy visible when the user began saving. */
export function menstrualPregnancyConfirmation(settings: CycleOnboarding, day: string): string | undefined {
  const pause = trackingPauses(settings).find(item => !item.through && item.status === "pregnant");
  if (pause) return day >= (pause.confirmedOn ?? pause.from) ? pause.reportKey ?? pause.from : undefined;
  return !settings.trackingPauses?.length && (settings.pregnant || settings.pregnancyIntent === "pregnant")
    ? Object.keys(settings.pregnancyReports ?? {}).sort().reverse().find(key =>
        key <= day && !settings.pregnancyReports?.[key].resolved && settings.pregnancyReports?.[key].decision === "pregnant") ?? "legacy"
    : undefined;
}

export function confirmedMenstrualPregnancyEnding(settings: CycleOnboarding, day: string, consent: string | undefined): Partial<CycleOnboarding> {
  const required = menstrualPregnancyConfirmation(settings, day);
  if (!required && !consent) return {};
  if (!required || consent !== required) throw new Error("Pregnancy tracking changed. Review the entry before saving.");
  const patch = resumePregnancyPause(settings, day);
  const report = settings.pregnancyReports?.[required];
  return {
    ...patch,
    ...(report && !patch.pregnancyReports ? { pregnancyReports: { ...settings.pregnancyReports,
      [required]: { ...report, resolved: true, statusBreaks: [...new Set([...(report.statusBreaks ?? []), day])], outcome: "cycleResumed" } } } : {}),
    showPregnancyTracker: false,
  };
}
