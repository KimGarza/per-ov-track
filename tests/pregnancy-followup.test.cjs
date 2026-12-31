const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { join, dirname } = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const modules = {};
function load(path) {
  if (modules[path]) return modules[path];
  const exports = modules[path] = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports, require: name => load(join(dirname(path), name + ".ts")), Date });
  return exports;
}
const { applyPregnancyEdit, pregnancyStatusForDay, pregnancyReviewDate } = load("utils/pregnancyEdits.ts");
const { pregnancyReportForDay } = load("utils/onboarding.ts");
const { pregnancyCalendar } = load("utils/pregnancyCalendar.ts");
const day = "2025-12-31";
const confirmation = { id: "initial", day, status: "pregnant" };
const testEntry = { id: "test-1", day: "2026-01-02", result: "positive" };
const settings = () => ({
  cycleLength: 28, periodLength: 5, pregnant: true,
  pregnancyReports: { [day]: { reason: "test", decision: "pregnant", tests: [testEntry], statusEvents: [confirmation] } },
  trackingPauses: [{ from: day, confirmedOn: day, status: "pregnant", reportKey: day }],
});
const edit = { key: day, today: "2026-01-15", removedLateDays: [], resumeLastCycle: false };

test("correcting the current status closes the report whereas deleting the entry retains it", () => {
  const before = settings();
  const corrected = applyPregnancyEdit(before, { ...edit, statusChanges: {
    before: [confirmation], after: [{ ...confirmation, status: "notPregnant" }],
  } });
  assert.equal(corrected.pregnancyReports[day].resolved, true);
  assert.equal(corrected.trackingPauses.some(p => !p.through), false);
  const removed = applyPregnancyEdit(before, { ...edit, statusChanges: { before: [confirmation], after: [] } });
  assert.equal(removed.pregnancyReports[day].resolved, undefined);
  assert.equal(removed.pregnancyReports[day].tests.length, 1);
  assert.equal(pregnancyStatusForDay({ ...before, ...removed }, "2026-01-03"), undefined);
});

test("details stay attached to the original confirmation after an earlier entry is removed", () => {
  const before = settings(), earlier = { id: "older", day: "2025-12-29", status: "pregnant" };
  before.pregnancyReports[day].statusEvents.unshift(earlier);
  const patch = applyPregnancyEdit(before, { ...edit, statusChanges: {
    before: [earlier, confirmation], after: [confirmation],
  }, details: { originalEvent: confirmation, eventIndex: 1, discoveryDay: day, lastPeriod: "2025-11-28" } });
  assert.equal(patch.pregnancyReports[day].statusEvents[0].details.lastPeriod, "2025-11-28");
});

test("review date clamps month ends and does not stop carry-forward", () => {
  assert.equal(pregnancyReviewDate("2025-01-31"), "2025-11-30");
  assert.equal(pregnancyStatusForDay(settings(), "2026-10-30").event.status, "pregnant");
  assert.equal(pregnancyStatusForDay(settings(), "2026-10-31").event.status, "pregnant");
  assert.equal(pregnancyStatusForDay(settings(), day).event.status, "pregnant");
});

test("calendar clears preserve report entries and close only when the opening day is cleared", async () => {
  const { clearPregnancyCalendar } = await import("../server/api/pregnancy-calendar-reset.mjs");
  const partial = settings();
  clearPregnancyCalendar(partial, [{ from: "2026-01-01", through: "2026-01-03" }], "2026-01-15");
  assert.equal(partial.pregnancyReports[day].resolved, undefined);
  assert.equal(partial.pregnancyReports[day].tests.length, 1);
  assert.equal(pregnancyReportForDay(partial, testEntry.day), undefined);
  assert.equal(pregnancyCalendar(partial, "2026-01-15")[testEntry.day], undefined);
  assert.equal(pregnancyStatusForDay(partial, testEntry.day), undefined);
  assert.equal(pregnancyStatusForDay(partial, "2026-01-04").event.status, "pregnant");
  clearPregnancyCalendar(partial, [{ from: day, through: day }], "2026-01-15");
  assert.equal(partial.pregnancyReports[day].resolved, true);
  assert.equal(partial.trackingPauses.length, 0);
  const all = settings();
  clearPregnancyCalendar(all, [{ from: null, through: null }], "2026-01-15");
  assert.equal(all.pregnancyReports[day].calendarArchived, true);
  assert.equal(all.pregnancyReports[day].tests.length, 1);
  assert.equal(pregnancyStatusForDay(all, day), undefined);
});

test("concurrent additions merge in both orders and competing edits surface a conflict", async () => {
  const { mergeDocument } = await import("../server/api/sync-rules.mjs");
  const baseline = settings(), first = settings(), second = settings();
  first.pregnancyReports[day].tests.push({ id: "test-2", day, result: "negative" });
  second.pregnancyReports[day].tests.push({ id: "test-3", day, result: "unclear" });
  for (const [local, remote] of [[first, second], [second, first]]) {
    const merged = mergeDocument(baseline, local, remote, "settings", true);
    assert.deepEqual(merged.value.pregnancyReports[day].tests.map(t => t.id).sort(), ["test-1", "test-2", "test-3"]);
    assert.equal(merged.pregnancyConflict, undefined);
  }
  first.pregnancyReports[day].tests = [{ ...testEntry, result: "negative" }];
  second.pregnancyReports[day].tests = [{ ...testEntry, result: "unclear" }];
  const conflicted = mergeDocument(baseline, first, second, "settings", true);
  assert.equal(conflicted.pregnancyConflict, true);
});

test("outcome saves only against the original report and pause", () => {
  const { recordPregnancyOutcome } = load("utils/pregnancyOutcome.ts");
  const before = settings();
  const target = { key: day, report: JSON.stringify(before.pregnancyReports[day]), pause: JSON.stringify(before.trackingPauses[0]) };
  const outcome = { type: "ended", today: "2026-01-15" };
  const patch = recordPregnancyOutcome(before, before, {}, target, outcome);
  assert.equal(before.pregnancyReports[day].resolved, undefined);
  assert.equal(patch.pregnancyReports[day].resolved, true);
  assert.throws(() => recordPregnancyOutcome(before, { ...before, trackingPauses: [] }, {}, target, outcome), /report changed/);
  before.pregnancyReports[day].tests.push({ id: "other-device", day, result: "negative" });
  assert.throws(() => recordPregnancyOutcome(before, before, {}, target, outcome), /report changed/);
});

test("an old possible report stays open and a later confirmation can reuse it or explicitly replace it", () => {
  const { possibleReportNeedsReview, reportReviewSnapshot } = load("utils/pregnancyReportReview.ts");
  const key = "2026-01-01", today = "2026-03-01";
  const previous = { reason: "late", decision: "keep", lateDays: [key], tests: [testEntry] };
  const input = { cycleLength: 28, periodLength: 5, pregnancyReports: { [key]: previous } };
  assert.equal(possibleReportNeedsReview(previous, key, "2026-01-29", 28), false);
  assert.equal(possibleReportNeedsReview(previous, key, today, 28), true);
  assert.equal(input.pregnancyReports[key].resolved, undefined);
  const confirmation = { today, status: "pregnant", statusDay: today, removedLateDays: [], resumeLastCycle: false };
  const reuse = applyPregnancyEdit(input, { ...confirmation, key });
  assert.equal(reuse.pregnancyReports[key].tests[0], testEntry);
  assert.equal(reuse.pregnancyReports[key].statusEvents[0].day, today);
  const replacement = { key, action: "archive", snapshot: reportReviewSnapshot(input, key) };
  const archive = applyPregnancyEdit(input, { ...confirmation, key: today, replacement });
  assert.equal(archive.pregnancyReports[key].resolved, true);
  assert.equal(archive.pregnancyReports[key].tests[0], testEntry);
  assert.equal(archive.pregnancyReports[today].tests.length, 0);
  assert.equal(archive.trackingPauses[0].confirmedOn, today);
  const discard = applyPregnancyEdit(input, { ...confirmation, key: today, replacement: { ...replacement, action: "delete" } });
  assert.equal(discard.pregnancyReports[key], undefined);
  assert.equal(input.pregnancyReports[key].resolved, undefined);
  assert.throws(() => applyPregnancyEdit({ ...input, pregnancyReports: { [key]: { ...previous, tests: [] } } },
    { ...confirmation, key: today, replacement }), /report changed/);
});

test("a period edit targets only newly qualifying dates that overlap pregnancy", () => {
  const { pregnancyEndTarget, applyPregnancyEndConsent } = load("utils/menstrualPregnancySave.ts");
  const cfg = settings();
  const later = "2026-01-01";
  const spotting = { kind: "menstrual", flow: "spotting", bleedingType: "spotting" };
  const regular = { kind: "menstrual", flow: "normal", bleedingType: "period" };
  const before = { days: { [later]: "menstrual" }, observations: { [later]: spotting } };
  const target = pregnancyEndTarget(cfg, before, [later], "menstrual", regular);
  assert.equal(target.day, later);
  assert.throws(() => applyPregnancyEndConsent(cfg, target), /Review the entry/);
  assert.equal(applyPregnancyEndConsent(cfg, target, target.consent).pregnancyReports[day].resolved, true);
  assert.equal(pregnancyEndTarget(cfg, before, [later], "menstrual", spotting), undefined);
  assert.equal(pregnancyEndTarget(cfg, { ...before, observations: { [later]: regular } }, [later], "menstrual", regular), undefined);
  assert.equal(pregnancyEndTarget(cfg, { days: {} }, ["2025-12-30", day, later], "menstrual", regular).day, day);
  assert.equal(pregnancyEndTarget(cfg, before, [later], "menstrual", regular, false), undefined);
});

test("a remotely edited report cannot be silently archived or reopened by a competing save", async () => {
  const { mergePregnancyReport } = await import("../server/api/merge-pregnancy-entries.mjs");
  const base = settings().pregnancyReports[day];
  const closed = { ...base, resolved: true, outcome: "archived" };
  const edited = { ...base, tests: [...base.tests, { id: "remote", day, result: "negative" }] };
  const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  assert.equal(mergePregnancyReport(base, closed, edited, equal), undefined);
  assert.equal(mergePregnancyReport(base, edited, closed, equal), undefined);
});

test("tracker save resets the editor only after persistence succeeds", async () => {
  const calls = [];
  const state = [];
  let cursor = 0;
  let release;
  const persisted = new Promise(resolve => { release = resolve; });
  const exports = {};
  const fixtures = {
    react: {
      useState(initial) {
        const index = cursor++;
        if (!(index in state)) state[index] = typeof initial === "function" ? initial() : initial;
        return [state[index], value => { state[index] = value; }];
      },
    },
    "./CycleDataProvider": { useCycleData: () => ({
      data: { days: {}, observations: {} }, onboarding: settings(), changeTrackingSettings: () => persisted,
    }) },
    "./ThemeProvider": { useAppTheme: () => ({ styles: {}, theme: { fonts: {} } }) },
    "./useToday": { useToday: () => "2026-01-15" },
    "./pregnancyEditorControls": { pregnancyDateInput: () => () => null, pregnancyEditorControls: () => ({}) },
    "expo-crypto": { randomUUID: () => "test-id" },
    "@/utils/cycleAnchors": { effectiveTrackingSettings: (_, value) => value },
    "@/utils/cycleModel": { cycleSchedule: () => ({ events: [] }) },
    "@/data/pregnancy-verses.json": { default: [{}] },
    "react/jsx-runtime": { jsx: () => null, jsxs: () => null },
  };
  vm.runInNewContext(ts.transpileModule(readFileSync("components/usePregnancyReportEditor.tsx", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, {
    exports,
    require: name => fixtures[name] ?? (name.startsWith("@/utils/") ? load(name.slice(2) + ".ts") : {}),
  });
  const props = { day, setOwner() {}, onClose: () => calls.push("closed"), onSaved: key => calls.push(key) };
  const render = () => {
    cursor = 0;
    return exports.usePregnancyReportEditor(props);
  };
  render().setStagedTests([]);
  render().saveChanges();
  assert.deepEqual(calls, []);
  release();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, [day]);
});

test("editing confirmed pregnancy dates updates the linked missed period without changing other reports", () => {
  const before = settings();
  Object.assign(before.pregnancyReports[day], {
    reason: "late", lateDays: ["2025-12-20", day],
    expectedPeriodsByDay: { "2025-12-20": "2025-12-19", [day]: "2025-12-28" },
    lastMenstrualStartsByDay: { "2025-12-20": { day: "2025-11-20" }, [day]: { day: "2025-11-25" } },
  });
  const changed = applyPregnancyEdit(before, { ...edit, details: { originalEvent: confirmation,
    discoveryDay: day, expectedPeriod: "2025-12-29", lastPeriod: "2025-12-01" } });
  const report = changed.pregnancyReports[day];
  assert.equal(report.expectedPeriodsByDay[day], "2025-12-29");
  assert.equal(report.expectedPeriodsByDay["2025-12-20"], "2025-12-19");
  assert.equal(report.lastMenstrualStartsByDay[day].day, "2025-12-01");
  assert.equal(changed.trackingPauses[0].lastPeriod, "2025-12-01");
  const cleared = applyPregnancyEdit({ ...before, ...changed }, { ...edit, details: {
    originalEvent: report.statusEvents[0], discoveryDay: day } });
  assert.equal(cleared.pregnancyReports[day].expectedPeriodsByDay[day], undefined);
  assert.equal(cleared.pregnancyReports[day].lastMenstrualStartsByDay[day], undefined);
});
