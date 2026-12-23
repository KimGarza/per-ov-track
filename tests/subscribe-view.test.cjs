const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const ts = require("typescript");
const vm = require("node:vm");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");

const code = ts.transpileModule(fs.readFileSync("src/app/subscribe.tsx", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
function render(status, access, dismissDevPaywall) {
  const exports = {};
  const Container = ({ children }) => React.createElement("div", null, children);
  const Button = ({ children }) => React.createElement("button", null, children);
  vm.runInNewContext(code, { exports, require(name) {
    if (name === "react" || name === "react/jsx-runtime") return require(name);
    if (name === "react-native") return { ScrollView: Container, View: Container, ActivityIndicator: Container };
    if (name === "react-native-safe-area-context") return { SafeAreaView: Container };
    if (name === "expo-router") return { useLocalSearchParams: () => ({}), router: {}, Redirect: Container };
    if (name.endsWith("/CalendarGrid")) return { CalendarGrid: () => null };
    if (name.endsWith("/useToday")) return { useToday: () => "2026-12-19" };
    if (name.endsWith("/cycle")) return { parseDate: value => new Date(value) };
    if (name.endsWith("/Themed")) return { Text: Container };
    if (name.endsWith("/ModalCloseButton")) return { ModalCloseButton: ({ label }) => React.createElement("button", { "aria-label": label }, "×") };
    if (name.endsWith("/ActionButton")) return { ActionButton: Button };
    if (name.endsWith("/AuthProvider")) return { useAuth: () => ({ signOut() {} }) };
    if (name.endsWith("/useSubscriptionPreviewShortcut")) return { useSubscriptionPreviewShortcut: () => ({ armed: false, clear() {} }) };
    if (name.endsWith("/BillingContent")) return { BillingContent: ({ trialOption }) => React.createElement(Container, null, "Monthly", "Annual", trialOption, "Paid plans renew automatically") };
    if (name.endsWith("/ThemeProvider")) return { useAppTheme: () => ({ styles: {}, theme: { colors: {}, spacing: {} } }) };
    if (name.endsWith("/SubscriptionProvider")) return { useSubscription: () => ({ status, access, canEnter: false, chooseLater() {}, refresh() {}, dismissDevPaywall }) };
    throw Error(name);
  } });
  return renderToStaticMarkup(React.createElement(exports.default));
}

test("the existing free period offers a third card; expired or unverified access does not", () => {
  const trial = render("active", { active: true, accessKind: "free", freeAccessEndsAt: "2026-12-22T12:00:00Z" });
  assert.match(trial, /Free 3-Day Trial/);
  assert.match(trial, /Continue to app/);
  assert.ok(trial.indexOf("Annual") < trial.indexOf("Free 3-Day Trial"));
  for (const status of ["locked", "error"]) {
    const blocked = render(status, { active: false, accessKind: "free" });
    assert.doesNotMatch(blocked, /Free 3-Day Trial|Continue to app|Back to app|I already subscribed/);
  }
  assert.ok(trial.indexOf("My Account &amp; Privacy") < trial.indexOf("Help &amp; Support"));
  assert.ok(trial.indexOf("Help &amp; Support") < trial.indexOf("Sign out"));
  assert.ok(trial.indexOf("Sign out") < trial.indexOf("Terms of Service"));
  assert.ok(trial.indexOf("Terms of Service") < trial.indexOf("Privacy Policy"));
});

test("only the development paywall receives a close action during an access error", () => {
  assert.match(render("error", null, () => {}), /aria-label="Close paywall"/);
  assert.doesNotMatch(render("error", null), /Close paywall/);
});
