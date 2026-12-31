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
const accessExports = {};
vm.runInNewContext(ts.transpileModule(fs.readFileSync("src/services/subscriptionAccess.ts", "utf8"), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports: accessExports });
function render(status, access, canEnter = false) {
  const exports = {};
  const Container = ({ children }) => React.createElement("div", null, children);
  const Button = ({ children }) => React.createElement("button", null, children);
  vm.runInNewContext(code, { exports, require(name) {
    if (name === "@/constants/SupportAdmin") return { isSupportAdmin: () => false };
    if (name.endsWith("/useDevShortcut")) return { useDevShortcut: () => ({ open: false, tapProps: {}, close() {} }) };
    if (name === "@react-native-async-storage/async-storage") return {};
    if (name.endsWith("/ModalCloseButton")) return { ModalCloseButton: Button };
    if (name === "react" || name === "react/jsx-runtime") return require(name);
    if (name === "react-native") return { ScrollView: Container, View: Container, ActivityIndicator: Container, Platform: { OS: 'android' } };
    if (name === "react-native-safe-area-context") return { SafeAreaView: Container };
    if (name === "expo-router") return { useLocalSearchParams: () => ({}), router: {}, Redirect: ({href}) => React.createElement("div", null, href) };
    if (name.endsWith("/api")) return { ApiError: class extends Error {} };
    if (name.endsWith("/Themed")) return { Text: Container };
    if (name.endsWith("/ActionButton")) return { ActionButton: Button };
    if (name.endsWith("/AuthProvider")) return { useAuth: () => ({ signOut() {} }) };
    if (name.endsWith("/BillingContent")) return { BillingContent: ({ trialOption }) => React.createElement(Container, null, "Monthly", "Annual", trialOption, "Paid plans renew automatically") };
    if (name.endsWith("/ThemeProvider")) return { useAppTheme: () => ({ styles: {}, theme: { colors: {}, spacing: {} } }) };
    if (name.endsWith("/subscriptionAccess")) return accessExports;
    if (name.endsWith("/SubscriptionProvider")) return { useSubscription: () => ({ status, access, canEnter, chooseLater() {}, refresh() {} }) };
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
    const blocked = render(status, { active: false, accessKind: "none", freeAccessEndsAt: "2026-12-22T12:00:00Z" });
    assert.match(blocked, /Choose your plan/);
    assert.match(blocked, /Monthly/);
    assert.match(blocked, /Annual/);
    assert.doesNotMatch(blocked, /Loading welcome/);
    assert.doesNotMatch(blocked, /Free 3-Day Trial|Continue to app|Back to app|I already subscribed/);
    if (status === "error") assert.match(blocked, /Try again/);
    else {
      assert.doesNotMatch(blocked, /Try again/);
      assert.match(blocked, /Your free access has ended/);
    }
  }
  const expiredFree = render("locked", { active: false, accessKind: "free", freeAccessEndsAt: "2026-12-22T12:00:00Z" });
  assert.match(expiredFree, /Monthly/);
  assert.match(expiredFree, /Annual/);
  assert.doesNotMatch(expiredFree, /Free 3-Day Trial|Try again/);
  assert.ok(trial.indexOf("My Account &amp; Privacy") < trial.indexOf("Help &amp; Support"));
  assert.ok(trial.indexOf("Help &amp; Support") < trial.indexOf("Sign out"));
  assert.ok(trial.indexOf("Sign out") < trial.indexOf("Terms of Service"));
  assert.ok(trial.indexOf("Terms of Service") < trial.indexOf("Privacy Policy"));
});

test("verified subscription or preview dismisses the forced paywall", () => {
  for (const previewPlan of [undefined, "monthly", "annual"]) {
    const html = render("active", {active: true, subscriptionActive: true, accessKind: "subscription", previewPlan}, true);
    assert.match(html, /calendar/);
    assert.doesNotMatch(html, /Choose your plan|Monthly|Annual/);
  }
});
