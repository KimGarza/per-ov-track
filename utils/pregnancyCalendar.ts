import { addDays, daysBetween } from "./cycle";
import { reportLateDays, type CycleOnboarding, type PregnancyTest, type TrackingPause } from "./onboarding";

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

export function pregnancyCalendar(settings: CycleOnboarding) {
  const days: Record<string, PregnancyMarker[]> = {};
  const add = (day: string | undefined, mark: PregnancyMarker) => {
    if (day) (days[day] ??= []).push(mark);
  };
  for (const test of settings.pregnancyTests ?? []) add(test.day, test.result);
  for (const [key, report] of Object.entries(settings.pregnancyReports ?? {})) {
    const late = reportLateDays(report, key);
    if (report.expectedPeriodsByDay) {
      for (const day of late) add(day, "missed");
    } else if (late.length) add(report.expectedPeriod ?? late[0], "missed");
    for (const test of report.tests ?? []) add(test.day, test.result);
  }
  for (const pause of settings.trackingPauses ?? []) {
    if (!pause.confirmedOn && pause.status !== "pregnant" && pause.status !== "postpartum") continue;
    const { conception, delivery } = pregnancyDates(pause);
    add(conception, "conception");
    if (!pause.through || delivery && delivery <= pause.through) add(delivery, "delivery");
  }
  return days;
}

export function pregnancyWeek(settings: CycleOnboarding, day: string) {
  if (!settings.showPregnancyWeeks) return undefined;
  const active = settings.trackingPauses?.find(p => p.status === "pregnant" && !p.through);
  const delivery = active && pregnancyDates(active).delivery;
  if (!active || !delivery || day < active.from || day > delivery) return undefined;
  return Math.floor(daysBetween(addDays(delivery, -280), day) / 7);
}
