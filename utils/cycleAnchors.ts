import { addDays, daysBetween, reportedPeriodStarts, type CycleData, type CycleKind } from "./cycle";
import type { CycleOnboarding, TrackingPause } from "./onboarding";

export type CycleAnchor = { day: string; kind: CycleKind; recorded: boolean; inferred?: boolean; support?: string[]; episodeEnd?: string };

export function trackingPauses(config: CycleOnboarding): TrackingPause[] {
  return [...(config.trackingPauses ?? [])].filter(p => p.status !== "resolved").sort((a, b) => a.from.localeCompare(b.from));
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
  if (config.lastPeriodStart && valid(config.lastPeriodStart)) explicit.add(config.lastPeriodStart);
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
  const addsBridge = (a: string, b: string) => {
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
    const paired = !!next && predictionSegment(next, config) === predictionSegment(day, config) &&
      daysBetween(day, next) <= 2 && (daysBetween(day, next) === 1 || (!data.days[addDays(day, 1)] && !data.observations?.[addDays(day, 1)]));
    const marked = explicit.has(day);
    const linkedEnd = linked.get(day);
    // An adjacent earlier menstrual report is evidence of the same onset unless
    // the user deliberately kept a separate start or linked it to another episode.
    if (marked && previous?.inferred && sameSegment && elapsed <= 2 &&
        !(o?.kind === "menstrual" && o.anchorDecision === "confirmed")) {
      previous.support!.push(day);
      previous.episodeEnd = day;
      continue;
    }
    if (!marked && sameSegment && (elapsed <= 9 || previous.support?.includes(day))) {
      const last = previous.support!.filter(d => d < day).at(-1) ?? previous.day;
      addsBridge(last, day);
      if (!previous.support!.includes(day)) previous.support!.push(day);
      if (!previous.episodeEnd || day > previous.episodeEnd) previous.episodeEnd = day;
      continue;
    }
    if (!marked && !linkedEnd && o?.kind === "menstrual" && o.anchorDecision === "related") continue;
    if (!marked && !linkedEnd && elapsed <= 20 && !strong(day) && !paired) continue;
    if (!marked && !linkedEnd && o?.kind === "menstrual" && o.anchorDecision === "uncertain" && !paired) continue;
    if (!marked && o?.kind === "menstrual" && o.periodPosition === "ongoing" && o.periodStart && o.periodStart < day) continue;
    const anchor: CycleAnchor = { day, kind: "menstrual", recorded: true, inferred: !marked, support: linkedEnd && linkedEnd !== day ? [day, linkedEnd] : [day], episodeEnd: linkedEnd ?? day };
    periods.push(anchor);
  }
  const ovulationDates = [...new Set([...Object.keys(data.days).filter(day => data.days[day] === "ovulation"),
    ...(config.lastOvulation ? [config.lastOvulation] : [])])].filter(valid).sort();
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

export function isAtypicalEntry(data: CycleData, config: CycleOnboarding, day: string, kind: CycleKind) {
  const { periods, ovulations } = deriveAnchors(data, config, addDays(day, -1));
  const last = [...periods, ...ovulations].sort((a, b) => a.day.localeCompare(b.day)).at(-1);
  if (!last) return undefined;
  const elapsed = daysBetween(last.day, day);
  const atypical = kind === "menstrual" && last.kind === "menstrual" ? elapsed >= 10 && elapsed <= 20
    : kind === "ovulation" && last.kind === "ovulation" ? elapsed <= 7
    : elapsed <= 7;
  return atypical ? last : undefined;
}
