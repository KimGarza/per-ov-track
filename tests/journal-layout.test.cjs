const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const theme = { colors: { surface: "#ffbcbc", border: "#aa8888", text: "#4a101d", onBackground: "#280005" } };
const view = ({ children, style }) => {
  const s = Object.assign({}, ...[style].flat());
  return React.createElement("div", {
    "data-flex": s.flex, "data-wrap": s.flexWrap, "data-justify": s.justifyContent,
    "data-width": s.width,
  }, children);
};
function load(path) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, require(name) {
    if (name === "react" || name === "react/jsx-runtime") return require(name);
    if (name === "react-native") return { View: view, Pressable: view, ScrollView: view, StyleSheet: { create: s => s }, Platform: { OS: "web" } };
    if (name === "@/components/Themed") return { Text: view };
    if (name === "@/constants/Theme") return { designTokens: { fonts: { body: "sans-serif" } } };
    if (name === "./ThemeProvider") return { useAppTheme: () => ({ theme, styles: {} }) };
    if (name === "./DetailIcon") return { DetailIcon: view };
    if (name === "expo-symbols") return { SymbolView: view };
    if (name === "react-native-svg") return { default: view, Path: view };
    if (name === "./JournalField") return { JournalField: view, journalPlaceholderInk: "#825f58" };
    if (name === "./JournalLettering") return { JournalLettering: view };
    if (name === "./JournalTools") return { diaryFont: () => "Kalam", diaryInk: { text: "#4a101d" } };
    if (name === "./OptionPopover") return { OptionPopover: view };
    if (name === "@/server/api/sync-rules.mjs") return { journalLimits: {} };
    throw Error(name);
  } });
  return exports;
}

test("desktop toolbar spans the row while mobile retains two full-width groups", () => {
  const { JournalTools, defaultDiaryStyle } = load("components/JournalTools.tsx");
  const markup = compact => renderToStaticMarkup(React.createElement(JournalTools, {
    value: defaultDiaryStyle, compact, onChange() {}, onBullets() {}, defaultSize: 16,
  }));
  const desktop = markup(false);
  assert.match(desktop, /data-wrap="nowrap" data-justify="space-between"/);
  assert.match(desktop, /data-flex="1\.5" data-justify="space-between"/);
  assert.match(desktop, /data-flex="1" data-justify="space-between"/);
  const mobile = markup(true);
  assert.match(mobile, /data-wrap="wrap" data-justify="space-between"/);
  assert.equal((mobile.match(/data-justify="space-between" data-width="100%"/g) ?? []).length, 2);
});

test("external journal actions align with the edited page and retain save/discard callbacks", () => {
  const { JournalPageEditActions } = load("components/JournalPage.tsx");
  const events = [];
  for (const right of [false, true]) {
    const element = JournalPageEditActions({ right, disabled: false, inset: 8,
      onSave: () => events.push("save"), onDiscard: () => events.push("discard") });
    assert.equal(element.props.style.justifyContent, right ? "flex-end" : "flex-start");
    const [save, discard] = element.props.children;
    assert.equal(save.props.accessibilityLabel, "Save journal entry");
    assert.equal(discard.props.accessibilityLabel, "Discard journal changes");
    assert.equal(save.props.children.props.size, 25);
    assert.equal(discard.props.children.props.style.color, theme.colors.onBackground);
    assert.equal(save.props.disabled, false);
    save.props.onPress();
    discard.props.onPress();
  }
  assert.deepEqual(events, ["save", "discard", "save", "discard"]);
  const disabled = JournalPageEditActions({ right: false, disabled: true, inset: 8, onSave() {}, onDiscard() {} });
  assert.ok(disabled.props.children.every(child => child.props.disabled));
});

test("themed open journal artwork uses statically required WebP files", () => {
  const source = readFileSync("components/JournalSpread.tsx", "utf8");
  for (const directory of ["grace-and-bloom", "gothic-sanctuary"]) {
    const path = "assets/images/" + directory + "/open-journal.webp";
    assert.ok(source.includes('require("../' + path + '")'));
    const bytes = readFileSync(path);
    assert.equal(bytes.toString("ascii", 0, 4), "RIFF");
    assert.equal(bytes.toString("ascii", 8, 12), "WEBP");
  }
});
