const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

test("calendar art can repeat single daisies and trios without any lilies in the row", () => {
  const source = readFileSync("components/DecorativeFrame.tsx", "utf8")
    .replace(/const flowerRows = \[[\s\S]*?\n\];/, 'const flowerRows = [[flower("daisy"), flower("trio")], []];');
  const exports = {};
  const picture = ({ source }) => React.createElement("span", { "data-artwork": source });
  const view = ({ children }) => React.createElement("div", null, children);
  vm.runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, require(name) {
    if (name === "react") return { useState: () => [{ width: 390, height: 340 }, () => {}] };
    if (name === "react/jsx-runtime") return require(name);
    if (name === "react-native") return { Image: picture, View: view, StyleSheet: { absoluteFill: {} } };
    if (name === "./ThemeProvider") return { useAppTheme: () => ({
      name: "grace", theme: { frame: { inset: 5, stroke: 1 }, radius: { card: 12 } },
    }) };
    return name;
  } });
  const markup = renderToStaticMarkup(React.createElement(exports.CalendarArtwork));
  assert.match(markup, /watermark-daisy\.webp/);
  assert.match(markup, /watermark-daisy-trio\.webp/);
  assert.doesNotMatch(markup, /watermark-lily\.webp/);
});
