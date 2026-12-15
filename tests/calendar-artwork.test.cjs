const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

function calendarMarkup(name, gracePattern) {
  const source = readFileSync("components/DecorativeFrame.tsx", "utf8")
    .replace(/const flowerRows = \[[\s\S]*?\n\];/, 'const flowerRows = [[flower("daisy"), flower("trio")], []];');
  const exports = {};
  const picture = ({ source }) => React.createElement("span", { "data-artwork": source });
  const view = ({ children }) => React.createElement("div", null, children);
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, require(moduleName) {
    if (moduleName === "react") return { useId: () => ":lily:", useState: () => [{ width: 390, height: 340 }, () => {}] };
    if (moduleName === "react/jsx-runtime") return require(moduleName);
    if (moduleName === "react-native") return { Image: picture, View: view, StyleSheet: { absoluteFill: {} } };
    if (moduleName === "react-native-svg") return {
      __esModule: true, default: view, Defs: view, Filter: view, G: view,
      FeColorMatrix: () => null, Image: ({ href }) => picture({ source: href }),
    };
    if (moduleName === "./ThemeProvider") return { useAppTheme: () => ({
      name, theme: { frame: { inset: 5, stroke: 1 }, radius: { card: 12 }, colors: { accentOnBackground: "#A55552" } },
    }) };
    return moduleName;
  } });
  return renderToStaticMarkup(React.createElement(exports.CalendarArtwork, { gracePattern }));
}

test("Grace defaults to a single vintage lily image and Gothic keeps its moths", () => {
  const markup = calendarMarkup("grace");
  assert.match(markup, /vintage-lily-lineart\.png/);
  assert.doesNotMatch(markup, /watermark-/);
  assert.match(calendarMarkup("sanctuary"), /moths\.webp/);
});

test("calendar art can repeat single daisies and trios without any lilies in the row", () => {
  const markup = calendarMarkup("grace", "tiles");
  assert.match(markup, /watermark-daisy\.webp/);
  assert.match(markup, /watermark-daisy-trio\.webp/);
  assert.doesNotMatch(markup, /watermark-lily\.webp/);
});
