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

test("Contents paginates many dates and retains a saved page's date, address and book number", () => {
  const first = "2025-01-01";
  const today = "2026-12-14";
  const diary = Object.fromEntries(Array.from({ length: 365 }, (_, i) =>
    [cycle.addDays(first, i), "journal text"]));
  const modifiedAt = "2026-12-14T14:30:00.000Z";
  const diaryStyles = { [first]: {
    title: "First page",
    pages: { 4: { title: "Fourth entry", entry: "notes" } },
    bookPages: { 1: { number: 1 }, 4: { number: 48, modifiedAt } },
  } };
  const entries = contentsFor({ diary, diaryStyles });
  const capacity = contentsSlots(245, 1) * 2;
  assert.equal(entries.length, 366);
  assert.equal(entries[0].day, "2025-12-31");
  assert.ok(!entries.some(entry => entry.day === today));
  assert.ok(capacity >= 2 && capacity < entries.length);
  assert.equal(entries[0].bookNumber, undefined);
  const savedPage = entries.at(-1);
  assert.deepEqual({ ...savedPage }, { day: first, number: 4, bookNumber: 48, title: "Fourth entry", modifiedAt });
  assert.deepEqual(Array.from(filterContents(entries, "2025-01-01 page 48"), item => [item.day, item.number]),
    [[first, 4]]);
  assert.deepEqual(Array.from(filterContents(entries, "jan 1 2025"), item => item.number), [1, 4]);
  assert.equal(filterContents(entries, "page 99").length, 0);
  assert.equal(filterContents(entries, "48")[0].bookNumber, 48);
});
