const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function calendarMarkup(name) {
  const source = readFileSync("components/DecorativeFrame.tsx", "utf8");
  const exports = {};
  const picture = ({ source, style }) => React.createElement("span", {
    "data-artwork": source, "data-top": style?.top, "data-bottom": style?.bottom,
    "data-left": style?.left, "data-right": style?.right,
  });
  const view = ({ children, style }) => React.createElement("div", { "data-opacity": Object.assign({}, ...[style].flat()).opacity }, children);
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, require(moduleName) {
    if (moduleName === "react") return { useId: () => ":lily:", useState: () => [{ width: 390, height: 340 }, () => {}] };
    if (moduleName === "react/jsx-runtime") return require(moduleName);
    if (moduleName === "react-native") return { Image: picture, View: view, StyleSheet: { absoluteFill: {} } };
    if (moduleName === "react-native-svg") return {
      __esModule: true, default: view, Defs: view, Filter: view, G: view,
      FeColorMatrix: ({ values }) => React.createElement("span", { "data-tint": values }),
      Image: ({ href }) => picture({ source: href }),
    };
    if (moduleName === "./ThemeProvider") return { useAppTheme: () => ({
      name, theme: { frame: { inset: 5, stroke: 1 }, radius: { card: 12 }, colors: { accentOnBackground: "#A55552" } },
    }) };
    return moduleName;
  } });
  return renderToStaticMarkup(React.createElement(exports.CalendarArtwork));
}

test("Grace keeps both original corners over the line art, and Gothic tints the original moths", () => {
  const markup = calendarMarkup("grace");
  assert.match(markup, /vintage-lily-lineart\.png/);
  assert.match(markup, /data-opacity="0\.15"/);
  assert.doesNotMatch(markup, /watermark-/);
  assert.match(markup, /corner-curls\.png" data-top="0" data-left="0"/);
  assert.match(markup, /large-lily\.png" data-bottom="0" data-right="0"/);
  const gothic = calendarMarkup("sanctuary");
  assert.match(gothic, /moths\.webp/);
  assert.match(gothic, /data-tint="0\.2126 /);
});

test("month grid uses one ovulation flower, an explicit forecast outline, and no follicular marker", () => {
  const source = readFileSync("components/CalendarDayVisual.tsx", "utf8");
  const exports = {};
  const view = ({ style, children }) => React.createElement("div", { style: Object.assign({}, ...[style].flat()) }, children);
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, require(name) {
    if (name === "react/jsx-runtime") return require(name);
    if (name === "react-native") return { View: view, StyleSheet: { absoluteFill: {} } };
    if (name === "./CycleMarkers") return {
      DropMarker: ({ outline, outlineWidth }) => React.createElement("i", { "data-outline": outline, "data-width": outlineWidth }),
      FlowerMarker: () => React.createElement("i", { "data-flower": true }),
    };
    return {};
  } });
  const common = { selected: false, fill: "#ffe4e0", moonColor: "#123456", selectedDateOutline: "#000",
    predictedPeriodOutline: "#B65B72", predictedOutlineWidth: 1.3 };
  const markup = props => renderToStaticMarkup(React.createElement(exports.DayVisual, { ...common, ...props }));
  assert.match(markup({ kind: "menstrual", estimated: true }), /data-outline="#B65B72" data-width="1.3"/);
  assert.doesNotMatch(markup({ kind: "menstrual", estimated: false }), /data-outline=/);
  assert.equal((markup({ kind: "ovulation", estimated: true }).match(/data-flower=/g) ?? []).length, 1);
  const follicular = markup({ phase: "follicular", estimated: false });
  assert.doesNotMatch(follicular, /border-color:/);
  assert.doesNotMatch(follicular, /background-color:/);
  assert.match(markup({ phase: "luteal", estimated: false }), /background-color:#123456/);
  const selected = markup({ selected: true, estimated: false });
  assert.match(selected, /border-radius:100px;border-width:2\.5px;border-color:#000;background-color:transparent/);
  assert.doesNotMatch(selected, /background-color:(?!transparent)/);
  assert.equal((markup({ selected: true, kind: "ovulation", estimated: false }).match(/data-flower=/g) ?? []).length, 1);
});

test("month header retains both flourishes with compact sizing on mobile", () => {
  const exports = {};
  const view = ({ children }) => React.createElement("div", null, children);
  vm.runInNewContext(ts.transpileModule(readFileSync("components/CalendarMonthNavigation.tsx", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, require(name) {
    if (name === "react" || name === "react/jsx-runtime") return require(name);
    if (name === "react-native") return { View: view, Pressable: view };
    if (name === "./FieldBox") return { fieldWebProps: {} };
    if (name === "./Themed") return { Text: view };
    if (name === "./DecorativeFrame") return { TitleFlourish: ({ compact, mirrored }) =>
      React.createElement("i", { "data-compact": String(!!compact), "data-mirrored": String(!!mirrored) }) };
    if (name === "./ThemeProvider") return { useAppTheme: () => ({ theme: { colors: {}, opacity: {} } }) };
    if (name === "./calendarGridStyles") return { calendarGridStyles: () => ({}) };
    throw Error(name);
  } });
  for (const compact of [true, false]) {
    const markup = renderToStaticMarkup(React.createElement(exports.MonthNavigation, {
      month: new Date(2027, 0, 1), onChange() {}, headerActions: { compact, titleSize: 36, actionInset: 24, titleInset: 12 },
    }));
    assert.equal((markup.match(new RegExp('data-compact="' + compact + '"', "g")) ?? []).length, 2);
    assert.match(markup, /data-mirrored="true"/);
    assert.match(markup, /January 2027/);
  }
});

test("both calendar dividers retain the selected ink color and requested opacity", () => {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync("components/calendarGridStyles.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports, require(name) {
    if (name === "react-native") return { StyleSheet: { create: x => x } };
    if (name === "@/constants/Theme") return { createGlobalStyles: () => ({}) };
    throw Error(name);
  } });
  const rules = exports.calendarGridStyles({ colors: { calendarInk: "#4a0e0a" }, spacing: {}, layout: {}, calendar: {}, radius: {}, fonts: {} });
  for (const key of ["rowDivider", "columnDivider"]) {
    assert.equal(rules[key].backgroundColor, "#4a0e0a");
    assert.equal(rules[key].opacity, 0.35);
  }
});


test("today retains the same recorded and predicted marker colors and receives only its independent dot", () => {
  const exports = {};
  const view = ({ children, testID, style }) => React.createElement("div", { "data-testid": testID, "data-height": Object.assign({}, ...[style].flat()).height }, children);
  const baseTheme = {
    colors: {
      calendarInk: "#4a0e0a", calendarPeriod: "#bd2c3f", calendarPeriodFlow: { spotting: "#f8647b", light: "#d9344d", normal: "#af1f35", heavy: "#750d1d" },
      predictedPeriod: "#ffa8b2", calendarEstimatedOvulation: "#8ed7a2", calendarFertile: "#70b382",
      calendarHistoricalPeriodFlow: {}, calendarHistoricalOvulation: "#A0C690", calendarSurface: "#ffe4c8",
      onPeriod: "#ffffff", onFertile: "#ffffff",
    },
    calendar: { defaultRowHeight: 70, dayMaxWidth: 70 },
  };
  const dateKey = d => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
  vm.runInNewContext(ts.transpileModule(readFileSync("components/CalendarGrid.tsx", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, require(name) {
    if (name === "react" || name === "react/jsx-runtime") return require(name);
    if (name === "react-native") return { View: view, Pressable: ({ children, accessibilityLabel }) => React.createElement("button", { "aria-label": accessibilityLabel }, children) };
    if (name === "@/components/Themed") return { Text: view };
    if (name === "./CalendarDayVisual") return { DayVisual: ({ kind, fill }) => React.createElement("i", { "data-kind": kind, "data-fill": fill }) };
    if (name === "./CalendarMonthNavigation") return {};
    if (name === "./calendarGridStyles") return { calendarGridStyles: () => ({}), calendarTodayDotSize: 6 };
    if (name === "./FieldBox") return { fieldWebProps: {} };
    if (name === "./PregnancyCalendarMarker") return { PregnancyCalendarMarker: () => null };
    if (name === "@/utils/pregnancyCalendar") return { pregnancyMarkerLabel: {} };
    if (name === "@/utils/cycle") return { dateKey, otherSymptoms: () => ({}) };
    if (name === "@/utils/faith") return { christianDays: () => ({}) };
    if (name === "./ThemeProvider") return { useAppTheme: () => ({ name: "grace", theme: baseTheme }) };
    if (name === "./CycleMarkers") return { bleedingColor: (amount, colors) => colors[["spotting", "light", "normal", "heavy"][amount - 1]], OtherBleedingMarker: () => null };
    throw Error(name);
  } });
  for (const [month, weeks] of [[new Date(2026, 1, 1), 4], [new Date(2027, 0, 1), 6], [new Date(2027, 1, 1), 5]]) {
    const html = renderToStaticMarkup(React.createElement(exports.CalendarGrid, {
      month, today: "2028-01-01", days: {}, onSelect() {}, rowHeight: 50, fixedMonthHeight: true,
    }));
    const heights = [...html.matchAll(/data-height="([0-9.]+)"/g)].map(match => Number(match[1]));
    // Includes all seven cells in each real week, with the same total height.
    assert.equal(heights.length, weeks * 7);
    assert.ok(Math.abs(heights.reduce((sum, h) => sum + h, 0) / 7 - 300) < 0.001);
  }
  const today = "2027-01-06", earlier = "2027-01-05", next = "2027-01-07";
  for (const [kind, flow, logged, expected] of [
    ["menstrual", "spotting", true, "#f8647b"], ["menstrual", "light", true, "#d9344d"],
    ["menstrual", "normal", true, "#af1f35"], ["menstrual", "heavy", true, "#750d1d"],
    ["menstrual", undefined, false, "#ffa8b2"], ["ovulation", undefined, true, "#70b382"],
    ["ovulation", undefined, false, "#8ed7a2"],
  ]) {
    const keys = logged ? [earlier, today] : [today, next];
    const records = Object.fromEntries(keys.map(key => [key, kind]));
    const observations = Object.fromEntries(keys.map(key => [key, { kind, flow }]));
    const html = renderToStaticMarkup(React.createElement(exports.CalendarGrid, {
      month: new Date(2027, 0, 1), today, days: logged ? records : {}, predictedDays: logged ? {} : records,
      observations, onSelect() {},
    }));
    assert.equal((html.match(new RegExp('data-kind="' + kind + '" data-fill="' + expected + '"', "g")) ?? []).length, 2, kind + " " + flow);
    assert.equal((html.match(/data-testid="today-marker"/g) ?? []).length, 1);
  }
});
