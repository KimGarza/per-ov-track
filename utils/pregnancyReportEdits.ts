import { addDays, type CycleData } from "./cycle";
import { deriveAnchors, resumePregnancyPause } from "./cycleAnchors";
import { cycleSchedule } from "./cycleModel";
import { reportLateDays, type CycleOnboarding, type PregnancyReport } from "./onboarding";

export function lateDateLimits(data: CycleData, settings: CycleOnboarding, day: string) {
  const earliest = addDays(day, -90);
  const unpaused = { ...settings, trackingPauses: settings.trackingPauses?.filter(pause => !!pause.through) };
  const lastPeriod = deriveAnchors(data, unpaused, day).periods.at(-1)?.day;
  const min = lastPeriod && lastPeriod > earliest ? lastPeriod : earliest;
  const forecast = cycleSchedule(data, unpaused, day).events
    .filter(event => event.kind === "menstrual" && !event.recorded && event.day >= min && event.day <= day)
    .at(-1)?.day;
  return { min, max: day, suggested: forecast ?? day };
}

export function expectedForLateDay(report: PregnancyReport, day: string) {
  return report.expectedPeriodsByDay?.[day] ?? report.expectedPeriod;
}

export function editLateReport(report: PregnancyReport, key: string, previousDay: string | undefined, nextDay: string | undefined, expected: string, lastStart?: { day: string; estimated?: boolean }) {
  const remaining = reportLateDays(report, key).filter(day => day !== previousDay);
  const lateDays = [...new Set(nextDay ? [...remaining, nextDay] : remaining)].sort();
  const expectedPeriodsByDay: Record<string, string> = {};
  const lastMenstrualStartsByDay: NonNullable<PregnancyReport["lastMenstrualStartsByDay"]> = {};
  for (const day of lateDays) {
    const value = day === nextDay ? expected : expectedForLateDay(report, day);
    if (value) expectedPeriodsByDay[day] = value <= day ? value : day;
    const start = day === nextDay ? lastStart : report.lastMenstrualStartsByDay?.[day];
    if (start) lastMenstrualStartsByDay[day] = start;
  }
  return { ...report, reason: lateDays.length ? "late" as const : report.tests?.length ? "test" as const : report.reason, lateDays,
    expectedPeriod: undefined, expectedPeriodsByDay, lastMenstrualStartsByDay };
}

export function isEmptyPossibleReport(report: PregnancyReport, key: string) {
  return !report.resolved && report.decision !== "pregnant" && !reportLateDays(report, key).length && !report.tests?.length && !report.statusEvents?.length;
}

export function reportOwnsPossiblePause(settings: CycleOnboarding, key: string) {
  return settings.predictionsEnabled !== false && settings.trackingPauses?.some(pause =>
    !pause.through && pause.status === "pending" && (pause.reportKey ?? pause.from) === key);
}

export function finishPregnancyReport(settings: CycleOnboarding, key: string, action: "archive" | "delete", today: string, lastCycle: boolean): Partial<CycleOnboarding> {
  const reports = { ...settings.pregnancyReports };
  if (!reports[key]) return {};
  const pause = settings.trackingPauses?.find(p => !p.through);
  const ownsPause = !reports[key].resolved && !!pause && (pause.reportKey ?? pause.confirmedOn ?? pause.from) === key;
  const resume = ownsPause ? resumePregnancyPause(settings, lastCycle ? today : addDays(today, 1), lastCycle) : {};
  const current = resume.pregnancyReports?.[key] ?? reports[key];
  if (action === "archive") reports[key] = { ...current, resolved: true, statusBreaks: [...new Set([...(current.statusBreaks ?? []), today])], outcome: current.outcome ?? "archived" };
  else delete reports[key];
  return { ...resume, pregnancyReports: reports, ...(!settings.pregnancyReports?.[key]?.resolved && settings.showPregnancyTracker === undefined ? { showPregnancyTracker: false } : {}),
    ...(action === "delete" ? {
      trackingPauses: (resume.trackingPauses ?? settings.trackingPauses ?? []).map(interval =>
        (interval.reportKey ?? interval.confirmedOn ?? interval.from) === key
          ? { from: interval.from, through: interval.through, status: interval.status,
              waitForAnchor: interval.waitForAnchor, returnEstimate: false }
          : interval),
      pregnancyTests: (settings.pregnancyTests ?? []).filter(test => test.day !== key),
    } : {}) };
}


/** A reported day has one owner across the tracker and daily log. */
export function removeDuplicateLateDays(reports: Record<string, PregnancyReport>, key: string, days: string[]) {
  const next = { ...reports };
  for (const [otherKey, report] of Object.entries(reports)) {
    if (otherKey === key) continue;
    let updated = report;
    for (const day of days) {
      if (reportLateDays(updated, otherKey).includes(day))
        updated = editLateReport(updated, otherKey, day, undefined, "");
    }
    if (updated !== report) next[otherKey] = updated;
  }
  return next;
}
