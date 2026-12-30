import { applyLoggedRange, type CycleData, type CycleKind, type EstimatedPhase } from './cycle';

// A recorded observation has priority over an estimate. Pending future plans
// are not confirmed observations and can be removed without confirming them.
export function calendarDayActionState(data: CycleData, day: string, today: string, predicted?: CycleKind, phase?: EstimatedPhase) {
  const pending = !!data.pendingDays?.[day];
  const recorded = day <= today && !pending && !!(data.days[day] || data.observations?.[day]);
  const estimate = !recorded && !!(predicted || phase === 'luteal' || pending || day > today && data.days[day]);
  return { recorded, estimate, clearAllowed: day <= today };
}

// A single date's tracking content is removed without deleting diary pages,
// other dates, or pregnancy reports (which have independent safeguards).
export function removeCalendarDateLogs(data: CycleData, dates: readonly string[], today: string, clearContent: boolean, removePending = false) {
  let next = data;
  for (const day of dates) {
    if (day > today && !(removePending && data.pendingDays?.[day] && !clearContent)) throw new Error("Future days are view-only.");
    next = applyLoggedRange(next, null, day, day, today);
  }
  const observations = { ...next.observations };
  for (const [date, observation] of Object.entries(observations)) {
    if (observation.kind === "menstrual" && observation.periodStart && dates.includes(observation.periodStart))
      observations[date] = { ...observation, periodStart: undefined };
  }
  const journal = { ...next.journal };
  const reflections = { ...next.reflections };
  if (clearContent) for (const day of dates) { delete journal[day]; delete reflections[day]; }
  return { ...next, observations, journal, reflections };
}
