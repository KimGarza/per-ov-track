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
  const fieldCss = html.match(/^ {2}\[data-theme-field="standard"\] \{([^}]+)\}/m)?.[1];
  assert.ok(fieldCss, "the standard field rule must be independent of #root");
  for (const prefix of ["", "-moz-", "-webkit-"]) {
    assert.ok(fieldCss.includes(`${prefix}appearance: none !important;`));
  }
  assert.match(fieldCss, /outline: none !important;/);
  assert.match(fieldCss, /box-shadow: none !important;/);
  assert.match(fieldCss, /outline-offset: -2px;/);
  assert.doesNotMatch(html, /box-shadow: 0 0 0/);
});

function fieldHarness(platform) {
  let focused = false;
  const theme = { colors: { border: "theme-border", placeholder: "theme-placeholder" }, radius: { sm: 8 } };
  const styles = { fieldBorder: { borderColor: "theme-border", borderWidth: 1, borderRadius: 8 }, fieldFocused: { borderColor: "journal-focus" }, fieldError: { borderColor: "validation" } };
  const modules = {
    react: { useState: () => [focused, value => { focused = value; }] },
    "react/jsx-runtime": require("react/jsx-runtime"),
    "react-native": { Platform: { OS: platform }, TextInput: "input", View: "frame", Pressable: "button", StyleSheet: { flatten } },
    "./ThemeProvider": { useAppTheme: () => ({ styles, theme }) },
  };
  function load(file) {
    const exports = {};
    runInNewContext(ts.transpileModule(readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
    }).outputText, { exports, require: name => modules[name] });
    return exports;
  }
  modules["./FieldBox"] = load("components/FieldBox.tsx");
  return { ...load("components/ThemedInput.tsx"), ...modules["./FieldBox"] };
}

const flatten = style => Array.isArray(style)
  ? Object.assign({}, ...Array.from(style, flatten))
  : style || {};

test("standard fields keep the same frame and input styles on focus, typing, and blur", () => {
  for (const platform of ["web", "android", "ios"]) {
    for (const framed of [false, true]) {
      const { ThemedInput: Field } = fieldHarness(platform);
      const events = [];
      const props = {
        ...(framed ? { frameStyle: { padding: 10, borderColor: "inline-frame", borderRadius: 0, boxShadow: "frame ring" } } : {}),
        style: { paddingVertical: 7, borderTopColor: "inline", borderWidth: 8, outlineStyle: "solid", shadowColor: "inline" },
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
      const inputStyle = flatten(input.props.style);
      assert.equal(inputStyle.borderWidth, framed ? 0 : 1);
      assert.equal(inputStyle.paddingVertical, 7);
      assert.equal(inputStyle.borderTopColor, undefined);
      assert.equal(inputStyle.outlineStyle, undefined);
      assert.equal(inputStyle.outlineWidth, undefined);
      assert.equal(inputStyle.boxShadow, undefined);
      assert.equal(inputStyle.shadowColor, undefined);
      input.props.onFocus({});
      assert.deepEqual(appearance(Field(props)), appearance(initial));
      input.props.onChangeText("hello");
      assert.deepEqual(appearance(Field({ ...props, value: "hello" })), appearance(initial));
      input.props.onBlur({});
      assert.deepEqual(appearance(Field(props)), appearance(initial));
      assert.deepEqual(events, ["focus", "hello", "blur"]);
      const invalid = Field({ ...props, error: true });
      assert.deepEqual(appearance(invalid), appearance(initial));
      assert.equal(inputOf(invalid).props["aria-invalid"], true);
    }
  }
});

test("journal fields keep their own focus behavior and stay outside the web rule", () => {
  const { ThemedInput: Field } = fieldHarness("web");
  const props = { journal: true, frameStyle: {} };
  const initial = Field(props);
  const input = initial.props.children[2];
  assert.equal(input.props.dataSet, undefined);
  assert.equal(flatten(initial.props.style).borderColor, "theme-border");
  input.props.onFocus({});
  assert.equal(flatten(Field(props).props.style).borderColor, "journal-focus");
});


test("date and dropdown boxes share the theme border with no selection appearance", () => {
  const { FieldBox, FieldButton } = fieldHarness("web");
  const layout = { width: 120, padding: 8, borderBottomColor: "orange", outlineWidth: 4, boxShadow: "ring" };
  const frame = FieldBox({ style: layout });
  const normal = FieldButton({ style: layout, accessibilityState: { selected: false } });
  const selected = FieldButton({ style: layout, accessibilityState: { selected: true } });
  for (const field of [frame, normal, selected]) {
    assert.equal(field.props.dataSet?.themeField, "standard");
    assert.deepEqual(flatten(field.props.style), {
      width: 120, padding: 8, borderWidth: 1, borderRadius: 8, borderColor: "theme-border",
    });
  }
  assert.equal(selected.props.accessibilityState.selected, true);
});
