import { replacePregnancyReport, type ReportReplacement } from "./pregnancyReportReview";
import { addDays } from "./cycle";
import { resumePregnancyPause } from "./cycleAnchors";
import { reportVisibleOnDay, reportLateDays, type CycleOnboarding, type PregnancyReport, type PregnancyStatusEvent, type PregnancyTest, type TrackingPause } from "./onboarding";
import { editLateReport, finishPregnancyReport, isEmptyPossibleReport, removeDuplicateLateDays } from "./pregnancyReportEdits";

export type PregnancyEdit = {
  key: string;
  today: string;
  replacement?: ReportReplacement;
  late?: { original?: string; day?: string; expected: string; lastStart?: { day: string; estimated?: boolean } };
  removedLateDays: string[];
  tests?: { before: PregnancyTest[]; after: PregnancyTest[] };
  tracking?: "pause" | "keep";
  status?: "pregnant" | "notPregnant" | "unsure";
  statusDay?: string;
  statusId?: string;
  statusChanges?: { before: PregnancyStatusEvent[]; after: PregnancyStatusEvent[] };
  reopen?: boolean;
  resumeLastCycle: boolean;
  lastPeriod?: string;
  expectedPeriod?: string;
  details?: { eventIndex?: number; originalEvent?: PregnancyStatusEvent; originalDay?: string; expectedPeriod?: string; discoveryDay: string; lastPeriod?: string; conception?: string; dueDate?: string };
};

export function canReopenPregnancy(settings: CycleOnboarding, key: string) {
  return !settings.pregnancyReports?.[key]?.calendarArchived && !Object.entries(settings.pregnancyReports ?? {}).some(([id, report]) => id !== key && !report.resolved) &&
    !settings.trackingPauses?.some(pause => !pause.through && (pause.reportKey ?? pause.from) !== key);
}

export function pregnancyStatusEvents(settings: CycleOnboarding, key: string): PregnancyStatusEvent[] {
  const report = settings.pregnancyReports?.[key];
  if (!report) return [];
  if (report.statusEvents) return report.statusEvents;
  const pause = settings.trackingPauses?.find(item => (item.reportKey ?? item.from) === key);
  const events: PregnancyStatusEvent[] = [];
  if (pause?.confirmedOn || report.decision === "pregnant")
    events.push({ day: pause?.confirmedOn ?? key, status: "pregnant" });
  if (report.outcome === "ended" || report.outcome === "birth")
    events.push({ day: pause?.birthDate ?? pause?.through ?? pause?.outcomeRecordedOn ?? key, status: report.outcome });
  if (report.resolved && !report.outcome) events.push({ day: key, status: "notPregnant" });
  return events;
}

const byStatusDay = (a: PregnancyStatusEvent, b: PregnancyStatusEvent) => a.day.localeCompare(b.day);

export function pregnancyReviewDate(confirmedDay: string) {
  const [year, month, date] = confirmedDay.split("-").map(Number);
  const end = new Date(Date.UTC(year, month + 10, 0)).getUTCDate();
  return new Date(Date.UTC(year, month + 9, Math.min(date, end))).toISOString().slice(0, 10);
}

/** Timeline projection only. No daily check-in is written for a carried status. */
export function pregnancyStatusForDay(settings: CycleOnboarding, day: string, reportKey?: string) {
  const candidates = Object.entries(settings.pregnancyReports ?? {}).flatMap(([key, report]) => {
    if (reportKey && key !== reportKey || !reportKey && !reportVisibleOnDay(report, day)) return [];
    const events = pregnancyStatusEvents(settings, key);
    const dated = [...events].filter(item => item.day <= day).sort(byStatusDay);
    const isTerminal = (item: PregnancyStatusEvent) => item.status === "notPregnant" || item.status === "ended" || item.status === "birth";
    const closing = report.resolved ? dated.filter(isTerminal).at(-1) : undefined;
    const event = closing ?? dated.at(-1);
    if (!event) return [];
    const pause = settings.trackingPauses?.filter(item => (item.reportKey ?? item.from) === key).at(-1);
    const terminal = events.some(isTerminal);
    const legacyLimit = report.resolved && !terminal && !report.statusBreaks?.length
      ? (pause?.outcomeRecordedOn ?? pause?.through ?? [...events].sort(byStatusDay).at(-1)?.day ?? key) : undefined;
    if (event.day !== day && (event.status !== "pregnant" && event.status !== "unsure" ||
        report.statusBreaks?.some(date => date >= event.day && date <= day) ||
        legacyLimit && day > legacyLimit)) return [];
    const latestConfirmation = events.filter(item => item.status === "pregnant").sort(byStatusDay).at(-1);
    return [{ key, event, details: event.details ?? (event === latestConfirmation ? pause : undefined) }];
  });
  return candidates.sort((a, b) => byStatusDay(a.event, b.event) || a.key.localeCompare(b.key)).at(-1);
}

export function applyPregnancyEdit(settings: CycleOnboarding, edit: PregnancyEdit): Partial<CycleOnboarding> {
  if (edit.replacement) {
    if (!edit.late?.day && edit.status !== "pregnant" && !edit.tests?.after.length)
      throw new Error("Add an entry before starting a new report.");
    const closure = replacePregnancyReport(settings, edit.replacement, edit.key);
    const next = applyPregnancyEdit({ ...settings, ...closure }, { ...edit, replacement: undefined });
    return { ...closure, ...next, showPregnancyTracker: true };
  }
  const { key, today, late, removedLateDays, tests, tracking, status, resumeLastCycle } = edit;
  const previous = settings.pregnancyReports?.[key];
  if (edit.reopen && (!previous?.resolved || !canReopenPregnancy(settings, key)))
    throw new Error("Close the current pregnancy report before reopening this one.");
  if (previous?.resolved && !edit.reopen)
    throw new Error("Reopen this pregnancy report before changing it.");
  if (!previous && !canReopenPregnancy(settings, key))
    throw new Error("There is already an active pregnancy report.");
  const legacyTests = (settings.pregnancyTests ?? []).filter(test => test.day === key);
  let report: PregnancyReport = previous ?? { reason: "late", decision: "keep", lateDays: [], tests: legacyTests };
  const beforeEvents = pregnancyStatusEvents(settings, key);
  const currentlyOpen = settings.trackingPauses?.find(pause => !pause.through);
  if (edit.reopen) report = { ...report, resolved: false, outcome: undefined,
    decision: currentlyOpen?.status === "pregnant" && (currentlyOpen.reportKey ?? currentlyOpen.from) === key ? "pregnant" : "keep",
    statusEvents: beforeEvents };
  if (edit.statusChanges && JSON.stringify(beforeEvents) !== JSON.stringify(edit.statusChanges.before))
    throw new Error("The pregnancy history changed. Reopen the editor and try again.");
  const statusDay = edit.statusDay ?? today;
  const events = [...(edit.statusChanges?.after ?? beforeEvents)];
  const byDay = byStatusDay;
  const previousLatest = [...beforeEvents].sort(byDay).at(-1);
  const editedLatest = [...events].sort(byDay).at(-1);
  if (status || edit.statusChanges) {
    if (status && [...events].sort(byDay).filter(event => event.day <= statusDay).at(-1)?.status !== status)
      events.push({ ...(edit.statusId ? { id: edit.statusId } : {}), day: statusDay, status, ...(status === "pregnant" && edit.lastPeriod ? { details: { lastPeriod: edit.lastPeriod } } : {}) });
    if (events.length > 100 || events.some(event => event.day > today))
      throw new Error("Check the pregnancy status dates.");
    report = { ...report, statusEvents: events, ...(edit.expectedPeriod ? { expectedPeriod: edit.expectedPeriod } : {}) };
  }
  if (tests) {
    if (JSON.stringify(report.tests ?? []) !== JSON.stringify(tests.before))
      throw new Error("Your pregnancy tests changed on another device. Reopen this editor and try again.");
    if (tests.after.length > 100) throw new Error("This report can hold up to 100 tests.");
    report = { ...report, tests: tests.after };
  }
  for (const day of removedLateDays) report = editLateReport(report, key, day, undefined, "");
  if (late?.day && (late.expected > late.day || late.day > today || late.lastStart && late.lastStart.day >= late.expected))
    throw new Error("Check the last menstrual start, expected period, and reported dates.");
  if (late) report = editLateReport(report, key, late.original, late.day, late.expected, late.lastStart);
  if (reportLateDays(report, key).length === 0 && report.tests?.length) report = { ...report, reason: "test" };
  const open = settings.trackingPauses?.find(pause => !pause.through);
  const ownsPause = open && (open.reportKey ?? open.from) === key;
  const dates = [...removedLateDays, ...[late?.original, late?.day].filter((day): day is string => !!day)];
  const reports = removeDuplicateLateDays({ ...settings.pregnancyReports, [key]: report }, key, dates);
  const patch = { pregnancyReports: reports, ...(legacyTests.length
    ? { pregnancyTests: settings.pregnancyTests?.filter(test => test.day !== key) } : {}) };
  const resumeDay = resumeLastCycle ? today : addDays(today, 1);
  const currentStatus = status && (!editedLatest || statusDay >= editedLatest.day) ? status : undefined;
  const correctedStatus = edit.statusChanges && editedLatest?.status !== previousLatest?.status ? editedLatest?.status : undefined;
  const confirms = currentStatus === "pregnant" || correctedStatus === "pregnant" &&
    editedLatest !== undefined && !beforeEvents.some(event => event.status === "pregnant" && event.day === editedLatest.day);
  if (currentStatus === "notPregnant" || correctedStatus === "notPregnant") {
    if (!previous && !report.tests?.length && !reportLateDays(report, key).length)
      throw new Error("Start a pregnancy report before marking it not pregnant.");
    const resume = ownsPause || !open ? resumePregnancyPause(settings, resumeDay, resumeLastCycle) : {};
    reports[key] = { ...report, resolved: true, reason: previous || report.tests?.length || reportLateDays(report, key).length
      ? report.reason : "notPregnant", decision: "keep", outcome: undefined };
    return { ...resume, ...patch };
  }
  if (!edit.reopen && !confirms && isEmptyPossibleReport(report, key) && open?.status !== "pregnant") {
    if (previous) return { ...patch, ...finishPregnancyReport({ ...settings, ...patch }, key, "delete", today, resumeLastCycle) };
    delete reports[key];
    return patch;
  }
  if (open?.status !== "pregnant" && open?.status !== "postpartum" && (!open || ownsPause)) {
    if (confirms || tracking === "pause") {
      const confirmationDay = currentStatus === "pregnant" ? statusDay : editedLatest?.day ?? statusDay;
      if (confirms && settings.trackingPauses?.some(interval => interval.through && interval.through >= confirmationDay))
        throw new Error("The confirmation date overlaps a previous tracking interval.");
      const pause: TrackingPause = {
        ...open,
        from: confirms ? (open?.from && open.from < confirmationDay ? open.from : confirmationDay) : open?.from ?? today, reportKey: key, status: confirms ? "pregnant" : "pending",
        ...(confirms ? { confirmedOn: confirmationDay, lastPeriod: edit.lastPeriod } : {
          frozenThrough: late?.expected || open?.frozenThrough,
          frozenSettings: { cycleLength: settings.cycleLength, periodLength: settings.periodLength, ovulationDay: settings.ovulationDay },
        }),
      };
      reports[key] = { ...report, decision: confirms ? "pregnant" : "pause", resolved: false };
      return { ...patch, ...(settings.showPregnancyTracker === undefined ? { showPregnancyTracker: true } : {}), pregnant: !!confirms, trackingPauses: [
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
  if (edit.statusChanges && ownsPause && open?.status === "pregnant" &&
      !editedLatest) {
    reports[key] = { ...report, decision: "keep" };
    return { ...resumePregnancyPause(settings, resumeDay, resumeLastCycle), ...patch };
  }
  if (edit.details && ownsPause && open?.status === "pregnant") {
    const { discoveryDay, lastPeriod, conception, dueDate } = edit.details;
    const updatedEvents = [...(reports[key].statusEvents ?? beforeEvents)];
    const latest = updatedEvents.map((event, index) => ({ event, index })).filter(({ event }) => event.status === "pregnant")
      .sort((a, b) => byDay(a.event, b.event)).at(-1)?.index;
    const original = edit.details.originalEvent;
    const matches = original ? updatedEvents.flatMap((event, index) =>
      (original.id ? event.id === original.id : JSON.stringify(event) === JSON.stringify(original)) ? [index] : []) : [];
    const index = original ? (matches.length === 1 ? matches[0] : undefined) :
      edit.details.originalDay ? updatedEvents.findIndex(event => event.status === "pregnant" && event.day === edit.details!.originalDay) :
      edit.details.eventIndex ?? latest;
    if (index === undefined || updatedEvents[index]?.status !== "pregnant")
      throw new Error("This pregnancy confirmation changed. Reopen the editor and try again.");
    const affected = updatedEvents[index];
    if (affected.day !== discoveryDay && updatedEvents.some(event => event.day === discoveryDay && event.status === "pregnant"))
      throw new Error("A confirmation already exists on that date.");
    updatedEvents[index] = { ...updatedEvents[index], day: discoveryDay, details: { lastPeriod, conception, dueDate } };
    // Correct the relevant missed-period record as well as the confirmation.
    // Keep other historical missed-period entries unchanged.
    const reportWithDetails = reports[key];
    const lateDay = reportLateDays(reportWithDetails, key).filter(day => day <= discoveryDay).at(-1);
    if (index === latest && lateDay && edit.details.expectedPeriod && edit.details.expectedPeriod > lateDay)
      throw new Error("The missed expected period cannot be after its reported date.");
    const correctedReport = index === latest
      ? lateDay
        ? editLateReport(reportWithDetails, key, lateDay, lateDay, edit.details.expectedPeriod ?? "", lastPeriod ? { day: lastPeriod } : undefined)
        : { ...reportWithDetails, expectedPeriod: edit.details.expectedPeriod }
      : reportWithDetails;
    reports[key] = { ...correctedReport, statusEvents: updatedEvents };
    return { ...patch, trackingPauses: settings.trackingPauses?.map(pause =>
      pause === open && index === latest ? { ...pause, lastPeriod, conception, dueDate } : pause) };
  }
  return patch;
}
