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
  const view = ({ children }) => React.createElement("div", null, children);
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
