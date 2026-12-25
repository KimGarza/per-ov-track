import { addDays, dateKey, daysBetween } from "./cycle";
import { expectedForLateDay } from "./pregnancyReportEdits";
import { pregnancyReviewDate } from "./pregnancyEdits";
import { reportVisibleOnDay, reportLateDays, type CycleOnboarding, type PregnancyTest, type TrackingPause } from "./onboarding";

export type PregnancyMarker = PregnancyTest["result"] | "missed" | "conception" | "delivery";
export const pregnancyMarkerLabel: Record<PregnancyMarker, string> = {
  missed: "Missed expected period",
  positive: "Positive pregnancy test",
  negative: "Negative pregnancy test",
  unclear: "Unclear pregnancy test",
  conception: "Estimated conception",
  delivery: "Estimated delivery",
};

export function pregnancyDates(pause: TrackingPause) {
  const delivery = pause.dueDate ?? (pause.lastPeriod ? addDays(pause.lastPeriod, 280)
    : pause.conception ? addDays(pause.conception, 266) : undefined);
  return { delivery, conception: pause.conception ?? (delivery ? addDays(delivery, -266) : undefined) };
}

export function pregnancyCalendar(settings: CycleOnboarding, today = dateKey(new Date())) {
  const days: Record<string, PregnancyMarker[]> = {};
  const add = (day: string | undefined, mark: PregnancyMarker) => {
    if (!day) return;
    const entries = days[day] ??= [];
    if (mark !== "missed" || !entries.includes(mark)) entries.push(mark);
  };
  for (const test of settings.pregnancyTests ?? []) add(test.day, test.result);
  for (const [key, report] of Object.entries(settings.pregnancyReports ?? {})) {
    if (report.calendarArchived) continue;
    for (const reported of reportLateDays(report, key)) {
      const expected = expectedForLateDay(report, reported) ?? reported;
      const start = expected <= reported ? expected : reported;
      const through = addDays(start, Math.max(1, settings.periodLength) - 1);
      for (let day = start; day <= through && day <= today; day = addDays(day, 1)) if (reportVisibleOnDay(report, day)) add(day, "missed");
    }
    for (const test of report.tests ?? []) if (reportVisibleOnDay(report, test.day)) add(test.day, test.result);
  }
  for (const pause of settings.trackingPauses ?? []) {
    if (!pause.confirmedOn && pause.status !== "pregnant" && pause.status !== "postpartum") continue;
    const { conception, delivery } = pregnancyDates(pause);
    const report = settings.pregnancyReports?.[pause.reportKey ?? pause.from];
    if (conception && (!report || reportVisibleOnDay(report, conception))) add(conception, "conception");
    if (delivery && (!pause.through || delivery <= pause.through) && (!report || reportVisibleOnDay(report, delivery))) add(delivery, "delivery");
  }
  return days;
}

export function pregnancyWeek(settings: CycleOnboarding, day: string) {
  if (!settings.showPregnancyWeeks) return undefined;
  const active = settings.trackingPauses?.find(p => p.status === "pregnant" && !p.through);
  const delivery = active && pregnancyDates(active).delivery;
  if (!active || !delivery || day < active.from || day > delivery) return undefined;
  const report = settings.pregnancyReports?.[active.reportKey ?? active.from];
  if (day >= pregnancyReviewDate(active.confirmedOn ?? active.from) || report && !reportVisibleOnDay(report, day)) return undefined;
  return Math.floor(daysBetween(addDays(delivery, -280), day) / 7);
}
