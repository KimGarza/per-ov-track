import { addDays } from "./cycle";
import { resumePregnancyPause } from "./cycleAnchors";
import { reportLateDays, type CycleOnboarding, type PregnancyReport, type PregnancyTest, type TrackingPause } from "./onboarding";
import { editLateReport, finishPregnancyReport, isEmptyPossibleReport, removeDuplicateLateDays } from "./pregnancyReportEdits";

export type PregnancyEdit = {
  key: string;
  today: string;
  late?: { original?: string; day?: string; expected: string };
  removedLateDays: string[];
  tests?: { before: PregnancyTest[]; after: PregnancyTest[] };
  tracking?: "pause" | "keep";
  status?: "pregnant" | "notPregnant";
  resumeLastCycle: boolean;
  lastPeriod?: string;
};

export function applyPregnancyEdit(settings: CycleOnboarding, edit: PregnancyEdit): Partial<CycleOnboarding> {
  const { key, today, late, removedLateDays, tests, tracking, status, resumeLastCycle } = edit;
  const previous = settings.pregnancyReports?.[key];
  const legacyTests = (settings.pregnancyTests ?? []).filter(test => test.day === key);
  let report: PregnancyReport = previous ?? { reason: "late", decision: "keep", lateDays: [], tests: legacyTests };
  if (tests) {
    if (JSON.stringify(report.tests ?? []) !== JSON.stringify(tests.before))
      throw new Error("Your pregnancy tests changed on another device. Reopen this editor and try again.");
    report = { ...report, tests: tests.after };
  }
  for (const day of removedLateDays) report = editLateReport(report, key, day, undefined, "");
  if (late) report = editLateReport(report, key, late.original, late.day, late.expected);
  if (reportLateDays(report, key).length === 0 && report.tests?.length) report = { ...report, reason: "test" };
  const open = settings.trackingPauses?.find(pause => !pause.through);
  const ownsPause = open && (open.reportKey ?? open.from) === key;
  const dates = [...removedLateDays, ...[late?.original, late?.day].filter((day): day is string => !!day)];
  const reports = removeDuplicateLateDays({ ...settings.pregnancyReports, [key]: report }, key, dates);
  const patch = { pregnancyReports: reports, ...(legacyTests.length
    ? { pregnancyTests: settings.pregnancyTests?.filter(test => test.day !== key) } : {}) };
  const resumeDay = resumeLastCycle ? today : addDays(today, 1);
  if (status === "notPregnant") {
    const resume = ownsPause || !open ? resumePregnancyPause(settings, resumeDay, resumeLastCycle) : {};
    reports[key] = { ...report, resolved: true, reason: previous || report.tests?.length || reportLateDays(report, key).length
      ? report.reason : "notPregnant", decision: "keep" };
    return { ...resume, ...patch, showPregnancyTracker: false };
  }
  if (status !== "pregnant" && isEmptyPossibleReport(report, key) && open?.status !== "pregnant") {
    if (previous) return { ...patch, ...finishPregnancyReport({ ...settings, ...patch }, key, "delete", today, resumeLastCycle) };
    delete reports[key];
    return patch;
  }
  if (open?.status !== "pregnant" && open?.status !== "postpartum" && (!open || ownsPause)) {
    if (status === "pregnant" || tracking === "pause") {
      const pause: TrackingPause = {
        ...open,
        from: open?.from ?? today, reportKey: key, status: status === "pregnant" ? "pregnant" : "pending",
        ...(status === "pregnant" ? { confirmedOn: today, lastPeriod: edit.lastPeriod } : {
          frozenThrough: late?.expected || open?.frozenThrough,
          frozenSettings: { cycleLength: settings.cycleLength, periodLength: settings.periodLength, ovulationDay: settings.ovulationDay },
        }),
      };
      reports[key] = { ...report, decision: status === "pregnant" ? "pregnant" : "pause", resolved: false };
      return { ...patch, showPregnancyTracker: true, pregnant: status === "pregnant", trackingPauses: [
        ...(settings.trackingPauses ?? []).filter(other => !!other.through && other.from < pause.from)
          .map(other => other.through! >= pause.from ? { ...other, through: addDays(pause.from, -1) } : other),
        pause,
      ] };
    }
    if (tracking === "keep") {
      reports[key] = { ...report, decision: "keep" };
      if (ownsPause) return { ...resumePregnancyPause(settings, resumeDay, resumeLastCycle), ...patch };
    }
  }
  return { ...patch, ...(!previous && !report.resolved ? { showPregnancyTracker: true } : {}) };
}
