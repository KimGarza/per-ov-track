// Keep dated reports intact while excluding their existing entries from daily views.
export function clearPregnancyCalendar(settings, ranges, today) {
  const all = ranges.some(range => !range.from);
  const contains = day => ranges.some(range => !range.from || range.from <= day && day <= range.through);
  const reports = { ...settings.pregnancyReports };
  const archived = new Set();

  for (const [key, report] of Object.entries(reports)) {
    if (all) {
      archived.add(key);
      reports[key] = { ...report, resolved: true, outcome: report.outcome ?? "archived", calendarArchived: true };
      continue;
    }
    const close = !report.resolved && contains(key);
    if (close) archived.add(key);
    const intervals = [...(report.calendarClears ?? []), ...ranges].sort((a, b) => a.from.localeCompare(b.from));
    const calendarClears = [];
    for (const { from, through } of intervals) {
      const previous = calendarClears.at(-1);
      if (previous && from <= previous.through) {
        if (through > previous.through) previous.through = through;
      } else calendarClears.push({ from, through });
    }
    if (calendarClears.length > 500) throw new Error("Too many separate cleared ranges.");
    reports[key] = {
      ...report, calendarClears,
      ...(close ? { resolved: true, outcome: "archived", statusBreaks: [...new Set([...(report.statusBreaks ?? []), today])] } : {}),
    };
  }

  // Legacy tests predate reports. Give them a historical owner before detaching them.
  const legacy = [];
  for (const test of settings.pregnancyTests ?? []) {
    if (!contains(test.day)) { legacy.push(test); continue; }
    const existing = reports[test.day];
    reports[test.day] = existing
      ? { ...existing, tests: [...(existing.tests ?? []), test] }
      : { reason: "test", decision: "keep", tests: [test], resolved: true, outcome: "archived", calendarArchived: true };
  }
  settings.pregnancyReports = reports;
  settings.pregnancyTests = legacy;
  settings.trackingPauses = (settings.trackingPauses ?? []).filter(pause => {
    const key = pause.reportKey ?? pause.from;
    return pause.through || !all && !archived.has(key);
  });
  if (!settings.trackingPauses.some(pause => !pause.through && pause.status === "pregnant")) {
    delete settings.pregnant;
    if (settings.pregnancyIntent === "pregnant") delete settings.pregnancyIntent;
  }
  if (!settings.trackingPauses.some(pause => !pause.through && pause.status === "postpartum")) {
    delete settings.postpartum;
    delete settings.breastfeeding;
  }
}
