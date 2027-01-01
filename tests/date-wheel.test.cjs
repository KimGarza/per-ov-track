const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const { runInNewContext } = require("node:vm");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const native = require("react-native-web");

function load(path, modules = {}) {
  const exports = {};
  runInNewContext(ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  }).outputText, { exports, require: name => modules[name] ?? require(name) });
  return exports;
}

const cycle = load("utils/cycle.ts");
const calendar = load("utils/dateWheel.ts", { "./cycle": cycle });
const { wheelDate, wheelOptions, setWheelPart } = calendar;

test("the wheel clamps calendar edges, leap days and field bounds with local date keys", () => {
  assert.equal(setWheelPart("2024-01-31", "month", 2, {}), "2024-02-29");
  assert.equal(setWheelPart("2024-02-29", "year", 2025, {}), "2025-02-28");
  assert.equal(wheelDate("2025-02-30", "2026-12-22", {}), "2026-12-22");
  const rules = { minDate: "2026-02-04", maxDate: "2026-03-06" };
  assert.deepEqual(Array.from(wheelOptions("2026-03-06", "month", rules)), [2, 3]);
  assert.deepEqual(Array.from(wheelOptions("2026-03-06", "day", rules)), [1, 2, 3, 4, 5, 6]);
  assert.equal(setWheelPart("2026-02-27", "month", 3, rules), "2026-03-06");
  assert.equal(wheelDate("2026-02-01", "2026-02-16", rules), "2026-02-04");
});

test("the clear-by-month wheel offers only months with saved entries", () => {
  const rules = { monthOnly: true, allowedMonths: ["2025-04", "2025-08", "2026-02"] };
  assert.deepEqual(Array.from(wheelOptions("2025-04-01", "year", rules)), [2025, 2026]);
  assert.deepEqual(Array.from(wheelOptions("2025-04-01", "month", rules)), [4, 8]);
  assert.equal(setWheelPart("2025-08-01", "year", 2026, rules), "2026-02-01");
  assert.equal(wheelDate("2024-01-01", "2026-12-22", rules), "2025-04-01");
});

const themeModule = load("constants/Theme.ts", {
  "react-native": native, "./grace-and-bloom.json": require("../constants/grace-and-bloom.json"),
});
const theme = themeModule.themes.grace;
const components = load("components/DatePickerDialog.tsx", {
  "react-native": native, "react-native-safe-area-context": { SafeAreaView: native.View },
  "@/utils/dateWheel": calendar, "./Themed": { Text: native.Text },
  "./ThemeProvider": { useAppTheme: () => ({ theme, styles: themeModule.createGlobalStyles(theme) }) },
  "./HistoryModal": { HistoryModal: ({ children }) => children },
  "./ModalCloseButton": { ModalCloseButton: ({ label }) => React.createElement("button", { "aria-label": label }) },
  "./FieldBox": { FieldButton: native.Pressable, fieldWebProps: { dataSet: { themeField: "standard" } } },
  "./useToday": { useToday: () => "2026-12-22" },
});
const jump = load("components/JumpToDateModal.tsx", {
  "@/utils/cycle": cycle, "@/utils/dateWheel": calendar, "./DatePickerDialog": components, "./useToday": { useToday: () => "2026-12-22" },
});

test("embedded fields show a readable date, while Jump to Date opens directly to the wheel", () => {
  const field = renderToStaticMarkup(React.createElement(components.DatePickerField, {
    label: "Expected period", value: "2026-11-29", onChange: () => {},
  }));
  assert.match(field, /Nov 29, 2026/);
  assert.doesNotMatch(field, /<(input|textarea)\b|Close date picker/);

  const dialog = renderToStaticMarkup(React.createElement(jump.JumpToDateModal, {
    initial: cycle.parseDate("2026-12-01"), visible: true, minDate: "2025-01-01", onClose: () => {}, onJump: () => {},
  }));
  assert.match(dialog, /Close date picker/);
  assert.match(dialog, /data-testid="jump-selected-date"/);
  assert.match(dialog, /data-testid="jump-title-divider"/);
  assert.ok(dialog.indexOf('data-testid="jump-selected-date"') < dialog.indexOf("Close date picker"));
  assert.ok(dialog.indexOf("Close date picker") < dialog.indexOf('data-testid="jump-title-divider"'));
  assert.match(dialog, /Month December|Month Dec/);
  assert.match(dialog, /Day 22/);
  assert.match(dialog, /Year 2026/);
  assert.match(dialog, />Cancel</);
  assert.match(dialog, />OK</);
});

test("a month-only dialog has month and year rollers without a day roller", () => {
  const dialog = renderToStaticMarkup(React.createElement(components.DatePickerDialog, {
    title: "Choose months", monthOnly: true, allowedMonths: ["2026-11", "2026-12"], selection: [],
    onCancel: () => {}, onConfirmMonths: () => {},
  }));
  assert.match(dialog, /Month Nov/);
  assert.match(dialog, /Year 2026/);
  assert.doesNotMatch(dialog, /aria-label="Day/);
});

test("jump date limits preserve saved history and clamp leap-day anniversaries", () => {
  const { jumpDateBounds } = calendar;
  const bounds = jumpDateBounds("2000-02-29", ["1890-01-12"]);
  assert.equal(bounds.minDate, "1890-01-12");
  assert.equal(bounds.maxDate, "2010-02-28");
});
