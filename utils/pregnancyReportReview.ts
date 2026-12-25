import { daysBetween } from "./cycle";
import { reportLateDays, type CycleOnboarding, type PregnancyReport } from "./onboarding";
import { finishPregnancyReport } from "./pregnancyReportEdits";

export type ReportReplacement = { key: string; action: "archive" | "delete"; snapshot: string };
export type ReviewEntry = "late" | "pregnant";

export function reportReviewSnapshot(settings: CycleOnboarding, key: string) {
  return JSON.stringify([settings.pregnancyReports?.[key], settings.trackingPauses?.find(pause => !pause.through)]);
}

export function possibleReportNeedsReview(report: PregnancyReport | undefined, key: string, day: string, cycleLength: number) {
  if (!report || report.resolved) return false;
  const last = [key, ...reportLateDays(report, key), ...(report.tests ?? []).map(test => test.day),
    ...(report.statusEvents ?? []).map(event => event.day)].sort().at(-1)!;
  return daysBetween(last, day) >= (cycleLength >= 15 && cycleLength <= 90 ? cycleLength : 28);
}

export function replacePregnancyReport(settings: CycleOnboarding, replacement: ReportReplacement, nextKey: string) {
  const report = settings.pregnancyReports?.[replacement.key];
  if (!report || report.resolved || reportReviewSnapshot(settings, replacement.key) !== replacement.snapshot)
    throw new Error("This report changed. Review it before starting a new report.");
  if (replacement.key >= nextKey || settings.pregnancyReports?.[nextKey])
    throw new Error("This report changed or the selected date already has a report. Review the date before saving.");
  return finishPregnancyReport(settings, replacement.key, replacement.action, nextKey, true);
}
