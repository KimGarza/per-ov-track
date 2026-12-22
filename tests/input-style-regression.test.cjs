const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");
const ts = require("typescript");

function sources(root) {
  return readdirSync(root, { withFileTypes: true }).flatMap(entry => {
    const file = join(root, entry.name);
    return entry.isDirectory() ? sources(file) : /\.tsx?$/.test(file) ? [file] : [];
  });
}

test("all bordered text input consumers use the shared themed field; journal writing stays borderless", () => {
  for (const file of [...sources("components"), ...sources("src/app")]) {
    if (["components/ThemedInput.tsx", "components/JournalField.tsx"].includes(file)) continue;
    assert.doesNotMatch(readFileSync(file, "utf8"), /<TextInput\b|<input\b|<textarea\b/, file);
  }
  const html = readFileSync("src/app/+html.tsx", "utf8");
  assert.match(html, /\n {2}:is\(input, textarea\)\[data-theme-field="standard"\] \{[^}]+outline: none !important;[^}]+box-shadow: none !important;/);
  assert.doesNotMatch(html, /box-shadow: 0 0 0/);
});

function fieldHarness(platform) {
  const exports = {};
  let focused = false;
  const theme = { colors: { border: "theme-border", placeholder: "theme-placeholder" }, radius: { sm: 8 } };
  const styles = { fieldFocused: { borderColor: "journal-focus" }, fieldError: { borderColor: "validation" } };
  const modules = {
    react: { useState: () => [focused, value => { focused = value; }] },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "react-native": { Platform: { OS: platform }, TextInput: "input", View: "frame" },
    "./ThemeProvider": { useAppTheme: () => ({ styles, theme }) },
  };
  const source = readFileSync("components/ThemedInput.tsx", "utf8");
  runInNewContext(ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, require: name => modules[name] });
  return exports.ThemedInput;
}

const flatten = style => Array.isArray(style)
  ? Object.assign({}, ...Array.from(style, flatten))
  : style || {};

test("standard fields keep the same frame and input styles on focus, typing, and blur", () => {
  for (const platform of ["web", "android", "ios"]) {
    for (const framed of [false, true]) {
      const Field = fieldHarness(platform);
      const events = [];
      const props = {
        ...(framed ? { frameStyle: { padding: 10 } } : {}),
        onFocus: () => events.push("focus"),
        onChangeText: value => events.push(value),
        onBlur: () => events.push("blur"),
      };
      const inputOf = field => framed ? field.props.children[2] : field;
      const appearance = field => [flatten(field.props.style), flatten(inputOf(field).props.style)];
      const initial = Field(props);
      const input = inputOf(initial);
      assert.equal(input.props.dataSet?.themeField, platform === "web" ? "standard" : undefined);
      assert.equal(flatten(initial.props.style).borderColor, "theme-border");
      assert.equal(flatten(input.props.style).borderWidth, framed ? 0 : 1);
      input.props.onFocus({});
      assert.deepEqual(appearance(Field(props)), appearance(initial));
      input.props.onChangeText("hello");
      assert.deepEqual(appearance(Field({ ...props, value: "hello" })), appearance(initial));
      input.props.onBlur({});
      assert.deepEqual(appearance(Field(props)), appearance(initial));
      assert.deepEqual(events, ["focus", "hello", "blur"]);
      assert.equal(flatten(Field({ ...props, error: true }).props.style).borderColor, "validation");
    }
  }
});

test("journal fields keep their own focus behavior and stay outside the web rule", () => {
  const Field = fieldHarness("web");
  const props = { journal: true, frameStyle: {} };
  const initial = Field(props);
  const input = initial.props.children[2];
  assert.equal(input.props.dataSet, undefined);
  assert.equal(flatten(initial.props.style).borderColor, "theme-border");
  input.props.onFocus({});
  assert.equal(flatten(Field(props).props.style).borderColor, "journal-focus");
});
