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

test("review date clamps month ends and only stops carry-forward", () => {
  assert.equal(pregnancyReviewDate("2025-01-31"), "2025-11-30");
  assert.equal(pregnancyStatusForDay(settings(), "2026-10-30").event.status, "pregnant");
  assert.equal(pregnancyStatusForDay(settings(), "2026-10-31"), undefined);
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
