const { test } = require("node:test");
const assert = require("node:assert/strict");
const ts = require("typescript"),
  fs = require("node:fs"),
  vm = require("node:vm"),
  path = require("node:path");
const cache = {};
function load(file) {
  if (cache[file]) return cache[file];
  const exports = {};
  cache[file] = exports;
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS },
    }).outputText,
    {
      exports,
      Date,
      require: (name) => load(path.join(path.dirname(file), name) + ".ts"),
    },
  );
  return exports;
}
const { cycleTimeline, cycleViewRange, periodStarts } = load("utils/cycleModel.ts");
const { analyzeCycles } = load("utils/cycleInsights.ts");
const config = {
  completed: false,
  cycleLength: 28,
  periodLength: 5,
  regularity: "regular",
};
const month = new Date(2026, 9, 1),
  today = "2026-10-07";
const data = () => ({ version: 1, days: {}, journal: {}, observations: {} });
function start(d, day) {
  d.days[day] = "menstrual";
  d.observations[day] = {
    kind: "menstrual",
    bleedingType: "period",
    periodPosition: "start",
  };
  return d;
}
test("empty/nonmenstrual reports never fabricate a cycle anchor; menstrual reports may infer a start", () => {
  for (const detail of [
    null,
    { flow: "spotting", periodPosition: "start" },
    { bleedingType: "spotting", periodPosition: "start" },
    { bleedingType: "other", periodPosition: "start" },
    { bleedingType: "period", periodPosition: "ongoing" },
    { bleedingType: "period", periodPosition: "end" },
  ]) {
    const d = data();
    if (detail) {
      d.days["2026-10-01"] = "menstrual";
      d.observations["2026-10-01"] = { kind: "menstrual", ...detail };
    }
    const result = cycleTimeline(d, config, today, month);
    if (!detail || detail.bleedingType === "other") {
      assert.equal(result.anchor, undefined);
      assert.equal(Object.keys(result.predicted).length, 0);
      assert.equal(Object.keys(result.phases).length, 0);
    } else {
      assert.equal(result.anchor, "2026-10-01");
      assert.equal(result.predicted["2026-10-29"], "menstrual");
    }
  }
});
test("missing daily logs cannot split a period, shorten its duration, or change the preferred cycle length", () => {
  const d = start(data(), "2026-10-01");
  d.days["2026-10-04"] = "menstrual";
  d.observations["2026-10-04"] = {
    kind: "menstrual",
    bleedingType: "period",
    periodPosition: "ongoing",
  };
  const result = cycleTimeline(d, config, today, month);
  assert.equal(periodStarts(d, today).length, 1);
  assert.equal(result.anchor, "2026-10-01");
  assert.equal(result.predicted["2026-10-29"], "menstrual");
  assert.equal(analyzeCycles(d, today, config).periodLength, 5);
  assert.equal(result.predicted["2026-10-04"], undefined);
});
test("a corrected earlier start shifts every derived phase and prediction without rewriting history", () => {
  const d = start(data(), "2026-10-04");
  const before = cycleTimeline(d, config, today, month);
  d.observations["2026-10-04"].periodPosition = "ongoing";
  start(d, "2026-10-01");
  const saved = JSON.stringify(d);
  const after = cycleTimeline(d, config, today, month);
  assert.equal(before.predicted["2026-10-18"], "ovulation");
  assert.equal(after.predicted["2026-10-15"], "ovulation");
  assert.equal(after.phases["2026-10-16"], "luteal");
  assert.equal(after.predicted["2026-10-29"], "menstrual");
  assert.equal(JSON.stringify(d), saved);
});
test("pregnancy/postpartum/hormonal contraception suppress ordinary cycle estimates; tracking is retained", () => {
  const d = start(data(), "2026-10-01");
  for (const patch of [
    { pregnant: true },
    { pregnancyIntent: "pregnant" },
    { postpartum: true },
    { breastfeeding: true },
    { contraception: "hormonal" },
    { contraception: "unknown" },
    { predictionsEnabled: false },
  ])
    assert.equal(
      Object.keys(
        cycleTimeline(d, { ...config, ...patch }, today, month).predicted,
      ).length,
      0,
    );
  assert.ok(
    Object.keys(
      cycleTimeline(
        d,
        { ...config, contraception: "nonhormonal" },
        today,
        month,
      ).predicted,
    ).length,
  );
  assert.equal(d.days["2026-10-01"], "menstrual");
});
test("suspected ovulation suggests a future period without inventing a historical start; stale period logs stop forecasting", () => {
  const d = data();
  d.days["2026-10-01"] = "ovulation";
  const result = cycleTimeline(d, config, today, month);
  assert.equal(result.anchor, undefined);
  assert.equal(result.predicted["2026-10-15"], "menstrual");
  assert.equal(result.nextPeriodStart, "2026-10-15");
  const old = start(data(), "2026-01-01");
  const stale = cycleTimeline(old, config, today, month);
  assert.equal(stale.stale, true);
  assert.equal(stale.nextPeriodStart, undefined);
  assert.equal(Object.keys(stale.predicted).length, 0);
});
test("reported starts across missed months preserve the observed gap instead of dividing it into invented cycles; explicit end dates alone teach duration", () => {
  const d = start(start(data(), "2026-08-01"), "2026-10-01");
  d.days["2026-10-05"] = "menstrual";
  d.observations["2026-10-05"] = {
    kind: "menstrual",
    bleedingType: "period",
    periodPosition: "end",
    periodStart: "2026-10-01",
  };
  const result = analyzeCycles(d, today, config);
  assert.equal(result.completedCycles, 1);
  assert.equal(result.intervals[0].days, 61);
  assert.equal(result.periodLength, 5);
  assert.equal(
    cycleTimeline(d, config, today, month).predicted["2026-10-29"],
    "menstrual",
  );
});
test("month boundaries and leap days use one custom-length timeline; recorded markings always win", () => {
  const d = start(data(), "2028-02-01");
  const c = { ...config, cycleLength: 30, periodLength: 3, ovulationDay: 17 };
  const timeline = cycleTimeline(d, c, "2028-02-02", new Date(2028, 2, 19));
  assert.equal(timeline.predicted["2028-03-02"], "menstrual");
  d.days["2028-03-02"] = "ovulation";
  assert.equal(
    cycleTimeline(d, c, "2028-03-02", new Date(2028, 2, 1)).predicted[
      "2028-03-02"
    ],
    undefined,
  );
});

test("a new suspected ovulation shifts the next estimate and luteal context without fabricating a period start", () => {
  const d = data();
  d.days["2026-10-10"] = "ovulation";
  let t = cycleTimeline(d, config, "2026-10-11", month);
  assert.equal(t.phases["2026-10-11"], "luteal");
  assert.equal(t.predicted["2026-10-24"], "menstrual");
  assert.equal(t.anchor, undefined);
  start(d, "2026-10-01");
  d.days["2026-10-10"] = undefined;
  delete d.days["2026-10-10"];
  d.days["2026-10-20"] = "ovulation";
  t = cycleTimeline(d, config, "2026-10-21", new Date(2026, 10, 1));
  assert.equal(t.predicted["2026-11-03"], "menstrual");
  assert.equal(t.anchor, "2026-10-01");
  assert.equal(config.cycleLength, 28);
});
test("variable or unknown profiles show wider approximate windows without changing the stated cycle length", () => {
  const d = start(data(), "2026-10-01");
  const regular = cycleTimeline(d, config, today, month),
    variable = cycleTimeline(
      d,
      { ...config, regularity: "variable" },
      today,
      month,
    );
  assert.equal(regular.predicted["2026-10-29"], "menstrual");
  assert.equal(variable.predicted["2026-10-29"], "menstrual");
  assert.ok(
    variable.windows["2026-10-29"].from < regular.windows["2026-10-29"].from,
  );
});

test("future plans remain unconfirmed even after their date passes, until the user explicitly records a start", () => {
  const d = start(data(), "2026-10-01");
  d.pendingDays = { "2026-10-01": true };
  assert.equal(cycleTimeline(d, config, "2026-10-10", month).anchor, undefined);
  delete d.pendingDays["2026-10-01"];
  assert.equal(
    cycleTimeline(d, config, "2026-10-10", month).anchor,
    "2026-10-01",
  );
  assert.equal(Object.keys(d.days).length, 1);
});

test("backfilled periods preserve their own days and do not create cycles or phases in the gap", () => {
  const current = start(data(), "2026-12-15");
  const backfilled = start(start(data(), "2026-12-15"), "2026-10-09");
  const chronological = start(start(data(), "2026-10-09"), "2026-12-15");
  const december = new Date(2026, 11, 1);
  const now = "2026-12-17";
  const result = cycleTimeline(backfilled, config, now, december);
  const currentOnly = cycleTimeline(current, config, now, december);
  assert.deepEqual(result.predicted, currentOnly.predicted);
  assert.deepEqual(result.phases, currentOnly.phases);
  assert.equal(result.nextPeriodStart, currentOnly.nextPeriodStart);
  assert.deepEqual(result.predicted, cycleTimeline(chronological, config, now, december).predicted);
  const october = cycleTimeline(backfilled, config, now, new Date(2026, 9, 1));
  assert.equal(october.predicted["2026-10-13"], "menstrual");
  assert.equal(october.predicted["2026-10-14"], undefined);
  assert.equal(Object.keys(october.phases).length, 0);
});
test("a recent backfill forecasts with configured timing and deleting it leaves stale records historical", () => {
  const d = start(start(data(), "2026-10-09"), "2026-11-26");
  const now = "2026-12-17";
  const december = new Date(2026, 11, 1);
  const settings = { ...config, cycleLength: 32 };
  assert.equal(cycleTimeline(d, settings, now, december).nextPeriodStart, "2026-12-28");
  delete d.days["2026-11-26"];
  delete d.observations["2026-11-26"];
  assert.equal(cycleTimeline(d, settings, now, december).nextPeriodStart, undefined);
});
test("outside-pattern bleeding is preserved without establishing a period anchor", () => {
  const d = start(data(), "2026-12-01");
  d.observations["2026-12-01"].unexpected = true;
  assert.equal(
    cycleTimeline(d, config, "2026-12-03", new Date(2026, 11, 1)).anchor,
    undefined,
  );
  assert.equal(d.days["2026-12-01"], "menstrual");
});
test("recent cycle dates edit directly but old-cycle dates retain historical handling", () => {
  const { recentCycleDay } = load("utils/cycleModel.ts");
  const d = start(data(), "2026-12-01");
  assert.equal(recentCycleDay(d, config, "2026-12-01", "2026-12-03"), true);
  assert.equal(recentCycleDay(d, config, "2026-11-30", "2026-12-03"), false);
  assert.equal(
    recentCycleDay(data(), config, "2026-12-01", "2026-12-03"),
    true,
  );
  assert.equal(
    recentCycleDay(data(), config, "2026-11-01", "2026-12-03"),
    false,
  );
});

test("six-month estimates follow the cycle length and move after a newly confirmed start", () => {
  const records = start(data(), "2026-10-01");
  const april = new Date(2027, 3, 1);
  const original = cycleTimeline(records, config, today, april);
  assert.equal(original.nextPeriodStart, "2026-10-29");
  assert.equal(original.predicted["2027-04-15"], "menstrual");
  assert.equal(original.predicted["2027-04-29"], "ovulation");
  const updated = cycleTimeline(start(records, "2026-10-30"), config, "2026-10-31", april);
  assert.equal(updated.predicted["2027-04-15"], undefined);
  assert.equal(updated.predicted["2027-04-16"], "menstrual");
});

test("a leap-day forecast carries into March and leaves an existing mark alone", () => {
  const records = start(data(), "2028-01-28");
  const settings = { ...config, cycleLength: 32, useCustomLengths: true };
  const february = cycleTimeline(records, settings, "2028-02-03", new Date(2028, 1, 1));
  assert.equal(february.predicted["2028-02-29"], "menstrual");
  records.days["2028-03-01"] = "ovulation";
  const march = cycleTimeline(records, settings, "2028-02-03", new Date(2028, 2, 1));
  assert.equal(march.predicted["2028-03-01"], undefined);
  assert.equal(march.predicted["2028-03-02"], "menstrual");
  assert.equal(records.days["2028-03-01"], "ovulation");
});

test("Cycle view includes the first recorded period and its forecast before a second cycle is logged", () => {
  const d = start(data(), "2026-10-03");
  const range = cycleViewRange(d, config, today, new Date(2026, 9, 5));
  assert.equal(range.start, "2026-10-03");
  assert.equal(range.next, "2026-10-31");
  assert.equal(range.through, "2026-10-30");
  assert.equal(range.expected, true);
  assert.equal(range.estimatedStart, undefined);
});

test("Cycle view can start from a first check-in without inventing a recorded period", () => {
  const d = data();
  d.journal["2026-10-03"] = { mood: "fine", notes: "", symptoms: "" };
  const range = cycleViewRange(d, config, today, new Date(2026, 9, 5));
  assert.equal(range.estimatedStart, "2026-10-03");
  assert.equal(range.next, undefined);
  assert.equal(range.through, today);
  assert.equal(cycleTimeline(d, config, today, month).anchor, undefined);
  const noForecast = cycleViewRange(d, { ...config, predictionsEnabled: false }, today, new Date(2026, 9, 5));
  assert.equal(noForecast.through, today);
  assert.equal(noForecast.next, undefined);
});

test("Cycle view uses the selected day when a month contains two starts", () => {
  const d = start(start(data(), "2026-10-01"), "2026-10-22");
  const range = cycleViewRange(d, config, "2026-10-26", new Date(2026, 9, 25));
  assert.equal(range.start, "2026-10-22");
  assert.equal(range.previous, "2026-10-01");
});

test("test results are dated history and a manually logged period only resumes a pregnancy pause by choice", () => {
  const { pregnancyReportForDay } = load("utils/onboarding.ts");
  const { resumePregnancyPause } = load("utils/cycleAnchors.ts");
  const scenario = {
    ...config,
    pregnancyReports: {
      "2026-09-27": {
        reason: "late", decision: "pause", lateDays: ["2026-09-27"],
        tests: [{ day: "2026-10-02", result: "negative" }, { day: "2026-10-02", result: "positive" }],
      },
    },
    trackingPauses: [{ from: "2026-09-27", status: "pending", reportKey: "2026-09-27" }],
  };
  const logs = data();
  start(logs, "2026-09-01");
  start(logs, "2026-10-05");
  assert.deepEqual(Array.from(pregnancyReportForDay(scenario, "2026-10-02").tests, row => row.result), ["negative", "positive"]);
  assert.equal(cycleTimeline(logs, scenario, today, month).mode, "pending");
  const resumed = { ...scenario, ...resumePregnancyPause(scenario, "2026-10-05") };
  assert.equal(cycleTimeline(logs, resumed, today, month).mode, "cycle");
  assert.equal(cycleTimeline(logs, resumed, today, month).anchor, "2026-10-05");
  assert.equal(resumed.pregnancyReports["2026-09-27"].tests.length, 2);
});

test("pregnancy visibility does not close an open report; the first new period closes a possible report", () => {
  const { pregnancyTrackerVisible, applyMenstrualStartToPregnancy } = load("utils/cycleAnchors.ts");
  const { pregnancyReportKey } = load("utils/onboarding.ts");
  const key = "2026-09-01";
  const report = { reason: "test", decision: "keep", tests: [
    { day: key, result: "negative" }, { day: "2026-09-22", result: "positive" },
  ] };
  const settings = { ...config, showPregnancyTracker: false, pregnancyReports: { [key]: report } };
  assert.equal(pregnancyTrackerVisible(settings, data()), false);
  assert.equal(pregnancyReportKey(settings, "2026-09-23", true), key);
  const patch = applyMenstrualStartToPregnancy(settings, "2026-10-01", data());
  assert.equal(patch.showPregnancyTracker, false);
  assert.equal(patch.pregnancyReports[key].outcome, "cycleResumed");
  assert.equal(patch.pregnancyReports[key].tests, report.tests);
});

test("only the first recorded period after pregnancy loss automatically hides the tracker", () => {
  const { applyMenstrualStartToPregnancy } = load("utils/cycleAnchors.ts");
  const settings = { ...config, showPregnancyTracker: true,
    trackingPauses: [{ from: "2026-05-01", through: "2026-09-01", status: "ended", waitForAnchor: true, outcomeDateKnown: true }] };
  assert.equal(applyMenstrualStartToPregnancy(settings, "2026-09-29", data()).showPregnancyTracker, false);
  assert.equal(applyMenstrualStartToPregnancy(settings, "2026-10-27", start(data(), "2026-09-29")).showPregnancyTracker, undefined);
});

test("late entries keep independent expected dates and only empty possible reports are removed", () => {
  const { editLateReport, expectedForLateDay, isEmptyPossibleReport, lateDateLimits } = load("utils/pregnancyReportEdits.ts");
  const key = "2026-10-01";
  const second = "2026-10-07";
  const original = { reason: "late", decision: "keep", expectedPeriod: "2026-09-29" };
  const both = editLateReport(original, key, undefined, second, "2026-10-05");
  assert.equal(expectedForLateDay(both, key), "2026-09-29");
  assert.equal(expectedForLateDay(both, second), "2026-10-05");
  const one = editLateReport(both, key, key, undefined, "");
  assert.equal(expectedForLateDay(one, key), undefined);
  const empty = editLateReport(one, key, second, undefined, "");
  assert.equal(isEmptyPossibleReport(empty, key), true);
  assert.equal(isEmptyPossibleReport({ ...empty, decision: "pregnant" }, key), false);
  assert.equal(isEmptyPossibleReport({ ...empty, tests: [{ day: second, result: "negative" }] }, key), false);
  const limits = lateDateLimits(start(data(), "2026-09-20"), config, second);
  assert.equal(limits.min, "2026-09-20");
  assert.equal(limits.max, second);
  assert.equal(limits.suggested, second);
});

test("a new menstrual log requires consent tied to the active confirmed pregnancy", () => {
  const { menstrualPregnancyConfirmation, confirmedMenstrualPregnancyEnding } = load("utils/cycleAnchors.ts");
  const key = "2026-09-25";
  const pregnancy = { ...config, pregnant: true, showPregnancyTracker: true,
    trackingPauses: [{ from: key, reportKey: key, status: "pregnant" }],
    pregnancyReports: { [key]: { reason: "test", decision: "pregnant", tests: [] } } };
  assert.equal(menstrualPregnancyConfirmation(pregnancy, today), key);
  assert.throws(() => confirmedMenstrualPregnancyEnding(pregnancy, today, undefined));
  assert.throws(() => confirmedMenstrualPregnancyEnding(pregnancy, today, "wrong-report"));
  assert.equal(pregnancy.pregnancyReports[key].resolved, undefined);
  const patch = confirmedMenstrualPregnancyEnding(pregnancy, today, key);
  assert.equal(patch.pregnancyReports[key].resolved, true);
  assert.equal(patch.showPregnancyTracker, false);
  assert.equal(menstrualPregnancyConfirmation({ ...pregnancy, ...patch }, today), undefined);
});

test("late entry removal and re-add keep one calendar marker and one dated owner", () => {
  const { editLateReport, removeDuplicateLateDays } = load("utils/pregnancyReportEdits.ts");
  const { pregnancyCalendar } = load("utils/pregnancyCalendar.ts");
  const { pregnancyReportKey, pregnancyReportForDay } = load("utils/onboarding.ts");
  const key = "2026-09-28", day = "2026-10-03", expected = "2026-09-30";
  const active = { reason: "late", decision: "keep", lateDays: [day, day], expectedPeriodsByDay: { [day]: expected } };
  const legacy = { reason: "late", decision: "keep", resolved: true, expectedPeriod: expected };
  const settings = { ...config, pregnancyReports: { [day]: legacy, [key]: active } };
  assert.equal(pregnancyReportKey(settings, day, true), key);
  assert.equal(pregnancyCalendar(settings, today)[day].length, 1);
  assert.equal(pregnancyCalendar(settings, today)[expected].length, 1);
  const removed = removeDuplicateLateDays({
    ...settings.pregnancyReports, [key]: editLateReport(active, key, day, undefined, ""),
  }, key, [day]);
  assert.equal(pregnancyReportForDay({ ...settings, pregnancyReports: removed }, day), undefined);
  const restored = editLateReport(removed[key], key, undefined, day, expected);
  const repeated = editLateReport(restored, key, day, day, expected);
  const updated = { ...settings, pregnancyReports: { ...removed, [key]: repeated } };
  assert.equal(pregnancyCalendar(updated, today)[day].length, 1);
  assert.equal(pregnancyReportForDay(updated, day).expectedPeriodsByDay[day], expected);
});

test("a shared pregnancy edit stages late and test changes without mutating saved settings", () => {
  const { applyPregnancyEdit } = load("utils/pregnancyEdits.ts");
  const { pregnancyReportForDay } = load("utils/onboarding.ts");
  const key = "2026-10-05";
  const initial = { ...config };
  const late = { day: key, expected: "2026-10-04" };
  const test = { day: key, result: "positive", type: "digital" };
  const edit = { key, today, late, removedLateDays: [], tests: { before: [], after: [test] },
    tracking: "keep", resumeLastCycle: false };
  const stage = applyPregnancyEdit(initial, edit);
  assert.equal(initial.pregnancyReports, undefined);
  const preview = { ...initial, ...stage };
  assert.equal(pregnancyReportForDay(preview, key).tests[0].type, "digital");
  assert.equal(preview.pregnant, undefined);
  assert.equal(pregnancyReportForDay(preview, key).expectedPeriodsByDay[key], late.expected);
  const confirmed = applyPregnancyEdit(preview, { key, today, removedLateDays: [], status: "pregnant", resumeLastCycle: false });
  assert.equal(confirmed.pregnant, true);
  assert.equal(confirmed.pregnancyReports[key].decision, "pregnant");
  assert.throws(() => applyPregnancyEdit(preview, edit), /another device/);
});

test("a missed-period window follows the expected start, stops at today and preserves older missed windows", () => {
  const { pregnancyCalendar } = load("utils/pregnancyCalendar.ts");
  const ledger = { ...config, pregnancyReports: {
    "2026-09-04": { reason: "late", decision: "keep", expectedPeriod: "2026-09-01", resolved: true },
    "2026-10-07": { reason: "late", decision: "keep", expectedPeriodsByDay: { "2026-10-07": "2026-10-06" } },
  } };
  const marks = pregnancyCalendar(ledger, today);
  assert.equal(marks["2026-09-01"][0], "missed");
  assert.equal(marks["2026-09-05"][0], "missed");
  assert.equal(marks["2026-09-06"], undefined);
  assert.equal(marks["2026-10-06"][0], "missed");
  assert.equal(marks["2026-10-07"][0], "missed");
  assert.equal(marks["2026-10-08"], undefined);
});

test("closed pregnancy reports retain dated entries and only reopen explicitly", () => {
  const { applyPregnancyEdit } = load("utils/pregnancyEdits.ts");
  const { pregnancyReportForDay } = load("utils/onboarding.ts");
  const key = "2026-10-03", closingDay = "2026-10-04";
  const first = { ...config, ...applyPregnancyEdit(config, { key, today: key, status: "pregnant", removedLateDays: [], resumeLastCycle: false }) };
  const closed = { ...first, ...applyPregnancyEdit(first, { key, today: closingDay, status: "notPregnant", removedLateDays: [], resumeLastCycle: false }) };
  assert.equal(closed.pregnancyReports[key].resolved, true);
  assert.equal(pregnancyReportForDay(closed, key).statusEvents[0].status, "pregnant");
  assert.equal(pregnancyReportForDay(closed, closingDay).statusEvents[0].status, "notPregnant");
  const request = { key, today: "2026-10-06", removedLateDays: [], resumeLastCycle: false };
  assert.throws(() => applyPregnancyEdit(closed, request), /Reopen/);
  const reopened = applyPregnancyEdit(closed, { ...request, reopen: true });
  assert.equal(reopened.pregnancyReports[key].resolved, false);
  assert.equal(reopened.pregnancyReports[key].decision, "keep");
  assert.equal(reopened.trackingPauses, undefined);
  assert.equal(reopened.pregnancyReports[key].statusEvents.length, 2);
  const another = { ...closed, pregnancyReports: { ...closed.pregnancyReports, "2026-10-05": { reason: "late", decision: "keep" } } };
  assert.throws(() => applyPregnancyEdit(another, { ...request, reopen: true }), /current pregnancy report/);
  const removed = applyPregnancyEdit(closed, { ...request, reopen: true,
    statusChanges: { before: closed.pregnancyReports[key].statusEvents, after: [closed.pregnancyReports[key].statusEvents[0]] } });
  assert.equal(removed.pregnancyReports[key].resolved, false);
  assert.equal(removed.pregnancyReports[key].statusEvents.length, 1);
  assert.equal(removed.trackingPauses, undefined);
});

test("pregnancy statuses allow same-day changes and skip repeated selections", () => {
  const { applyPregnancyEdit } = load("utils/pregnancyEdits.ts");
  const key = "2026-10-05";
  const input = { key, today: key, removedLateDays: [], resumeLastCycle: false,
    late: { day: key, expected: "2026-10-04", lastStart: { day: "2026-09-06", estimated: true } } };
  const first = { ...config, ...applyPregnancyEdit(config, { ...input, status: "unsure" }) };
  const second = { ...first, ...applyPregnancyEdit(first, { ...input, status: "pregnant" }) };
  const same = applyPregnancyEdit(second, { ...input, status: "pregnant" });
  assert.deepEqual(Array.from(same.pregnancyReports[key].statusEvents, event => event.status), ["unsure", "pregnant"]);
  assert.equal(same.pregnancyReports[key].lastMenstrualStartsByDay[key].day, "2026-09-06");
  assert.throws(() => applyPregnancyEdit(first, { ...input, late: { ...input.late, lastStart: { day: "2026-10-04" } } }), /dates/);
});

test("a selected tentative return date drives the forecast without a known loss date", () => {
  const { pregnancyReturnEstimate } = load("utils/cycleAnchors.ts");
  const chosen = "2026-10-29";
  const pause = { from: "2026-09-18", through: "2026-10-04", status: "ended",
    returnEstimate: true, returnEstimateDay: chosen, outcomeDateKnown: false, waitForAnchor: true };
  assert.equal(pregnancyReturnEstimate(pause), chosen);
  const { cycleSchedule } = load("utils/cycleModel.ts");
  const schedule = cycleSchedule({ days: {}, journal: {} }, { ...config, trackingPauses: [pause] }, "2026-10-06");
  assert.equal(schedule.recoveryEstimate, chosen);
});

test("daily pregnancy status is calculated, follows transitions, and stops at loss", () => {
  const { pregnancyStatusForDay } = load("utils/pregnancyEdits.ts");
  const { pregnancyReportForDay } = load("utils/onboarding.ts");
  const key = "2026-10-19";
  const preg = { day: key, status: "pregnant", details: { dueDate: "2027-06-04" } };
  const report = { reason: "test", decision: "pregnant", statusEvents: [preg, { day: "2026-10-21", status: "unsure" }],
    tests: [{ day: "2026-10-21", result: "negative" }] };
  const settings = { ...config, pregnancyReports: { [key]: report } };
  assert.equal(pregnancyStatusForDay(settings, "2026-10-20").event.status, "pregnant");
  assert.equal(pregnancyStatusForDay(settings, "2026-10-20").details.dueDate, "2027-06-04");
  assert.equal(pregnancyReportForDay(settings, "2026-10-20"), undefined);
  assert.equal(pregnancyStatusForDay(settings, "2026-10-21").event.status, "unsure");
  assert.equal(pregnancyReportForDay(settings, "2026-10-21").tests.length, 1);
  const ended = { ...settings, pregnancyReports: { [key]: { ...report, resolved: true, outcome: "ended",
    statusEvents: [...report.statusEvents, { day: "2026-10-22", status: "ended" }] } } };
  assert.equal(pregnancyStatusForDay(ended, "2026-10-22").event.status, "ended");
  assert.equal(pregnancyStatusForDay(ended, "2026-10-23"), undefined);
  assert.equal(pregnancyStatusForDay(ended, "2026-10-20").event.status, "pregnant");
});

test("editing an earlier confirmation keeps the latest confirmation and live dates intact", () => {
  const { applyPregnancyEdit, pregnancyStatusForDay } = load("utils/pregnancyEdits.ts");
  const key = "2026-10-01";
  const statusEvents = [{ day: key, status: "pregnant" }, { day: "2026-10-03", status: "unsure" },
    { day: "2026-10-04", status: "pregnant", details: { dueDate: "2027-06-06" } }];
  const pause = { from: key, reportKey: key, confirmedOn: "2026-10-04", status: "pregnant", dueDate: "2027-06-06" };
  const settings = { ...config, pregnancyReports: { [key]: { reason: "test", decision: "pregnant", statusEvents } }, trackingPauses: [pause] };
  const edited = { ...settings, ...applyPregnancyEdit(settings, { key, today, removedLateDays: [], resumeLastCycle: false,
    details: { eventIndex: 0, discoveryDay: key, dueDate: "2027-05-19" } }) };
  assert.equal(pregnancyStatusForDay(edited, key).details.dueDate, "2027-05-19");
  assert.equal(pregnancyStatusForDay(edited, "2026-10-05").details.dueDate, "2027-06-06");
  assert.equal(edited.trackingPauses[0].dueDate, "2027-06-06");
});
