const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(file, require) {
  const exports = {};
  const source = readFileSync(file, "utf8");
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports, require });
  return exports;
}
const cycle = load("utils/cycle.ts");
const { contentsFor, contentsSlots, filterContents } = load("utils/journalContents.ts", () => cycle);

test("Contents can paginate hundreds of journal entries and jump by date and page", () => {
  const first = "2025-01-01";
  const today = "2026-12-14";
  const diary = Object.fromEntries(Array.from({ length: 365 }, (_, i) =>
    [cycle.addDays(first, i), "journal text"]));
  const diaryStyles = { [first]: { title: "First page", pages: { 4: { title: "Fourth entry", entry: "notes" } } } };
  const entries = contentsFor({ diary, diaryStyles }, today, today);
  const capacity = contentsSlots(245, 1) * 2;
  assert.equal(entries.length, 367);
  assert.equal(entries[0].day, today);
  assert.ok(capacity >= 2 && capacity < entries.length);
  assert.deepEqual(
    Array.from(filterContents(entries, "2025-01-01 page 4"), item => [item.day, item.number, item.title]),
    [[first, 4, "Fourth entry"]],
  );
  assert.deepEqual(Array.from(filterContents(entries, "jan 1 2025"), item => item.number), [1, 4]);
  assert.equal(filterContents(entries, "page 99").length, 0);
  assert.equal(entries.at(-1).number, 4);
});
