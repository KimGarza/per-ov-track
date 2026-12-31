const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");
const vm = require("node:vm");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const native = require("react-native-web");
function render(mode, params = mode === "reset" ? { email: "test@example.test" } : {}) {
  let palette;
  const cache = new Map();
  const load = (relative) => {
    if (cache.has(relative)) return cache.get(relative);
    const exports = {};
    cache.set(relative, exports);
    const source = fs.readFileSync(
      path.join(__dirname, "..", relative),
      "utf8",
    );
    vm.runInNewContext(
      ts.transpileModule(source, {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          jsx: ts.JsxEmit.ReactJSX,
          esModuleInterop: true,
        },
      }).outputText,
      {
        exports,
        require: (name) => {
          if (name.endsWith("/diagnostics")) return { userError: () => "" };
          if (name.endsWith(".png"))
            return { uri: "/assets/" + path.basename(name) };
          if (name === "react" || name === "react/jsx-runtime")
            return require(name);
          if (name === "./grace-and-bloom.json") return require("../constants/grace-and-bloom.json");
          if (name === "react-native") return native;
          if (name === "@react-native-async-storage/async-storage")
            return {
              getItem: async () => null,
              setItem: async () => {},
              removeItem: async () => {},
            };
          if (name === "react-native-safe-area-context")
            return { SafeAreaView: native.View };
          if (name === "expo-router")
            return {
              useLocalSearchParams: () => params,
              router: {},
              Redirect: ({ href }) => React.createElement('span', { 'data-redirect': href }),
            };
          if (name.includes("AuthProvider"))
            return {
              useAuth: () => ({
                session: null,
                signIn: () => {
                  throw Error("Must be explicitly clicked");
                },
              }),
            };
          if (name.endsWith("/publishedTerms")) return { usePublishedTerms: () => ({}), prelaunchTerms: { version: "2026-12-02" } };
          if (name === "./PrivacyNotices") return {
            HealthPrivacyLink: () => React.createElement(native.Text, null, "Consumer Health Data Privacy Policy"),
          };
          if (name === "./DevAccountReset") return { DevAccountReset: () => null };
          if (name.endsWith("/useDevShortcut")) return { useDevShortcut: () => ({ open: false, tapProps: {} }) };
          if (name.endsWith("/ThemeProvider"))
            return {
              useAppTheme: () => ({
                theme: palette.themes.grace,
                styles: palette.createGlobalStyles(palette.themes.grace),
              }),
            };
          if (name === "./Themed") return { Text: native.Text };
          if (name === "./PanelNavigationGuard") return { usePanelNavigationGuard: () => () => () => {} };
          if (name === "./HistoryModal") return { HistoryModal: native.Modal };
          if (name === "./LegalPage") return { LegalViewer: () => null };
          if (name === "./LegalContent")
            return {
              LegalLinks: () =>
                React.createElement(
                  native.Text,
                  null,
                  "Privacy policy · Terms of Use",
                ),
            };
          if (["./AuthButton", "./AuthFields", "./ThemedInput", "./FieldBox", "./PasswordReset"].includes(name))
            return load(`components/${name.slice(2)}.tsx`);
          if (name.includes("authValidation"))
            return load("utils/authValidation.ts");
          if (name.endsWith("/passwordRecovery")) return { createRecoveryAttempt: () => ({}) };
          if (/services\/(cognito|api)$/.test(name)) return {};
          throw Error(name);
        },
      },
    );
    return exports;
  };
  palette = load("constants/Theme.ts");
  const { AuthForm } = load("components/AuthForm.tsx");
  return renderToStaticMarkup(React.createElement(AuthForm, { mode }));
}
test("signup shows email/password confirmation and both social choices, without address or phone", () => {
  const html = render("signup");
  assert.equal((html.match(/<input\b/g) || []).length, 3);
  for (const name of [
    "Email",
    "Create password",
    "Confirm password",
    "Google",
    "Apple",
    "Create account",
  ])
    assert.ok(html.includes(name));
  assert.match(html, /role="checkbox"/);
  assert.match(html, /Terms and Conditions/);
  assert.doesNotMatch(html, /aria-label="(?:Address|Phone)|type="tel"/);
});
test("signin, verification and password recovery expose the appropriate dedicated controls", () => {
  for (const [mode, count, action] of [
    ["signin", 2, "Forgot password?"],
    ["verify", 2, "Verify email"],
    ["forgot", 1, "Send verification code"],
    ["reset", 1, "Verify code"],
  ]) {
    const html = render(mode);
    assert.equal((html.match(/<input\b/g) || []).length, count, mode);
    assert.ok(html.includes(action), mode);
    if (mode === "verify" || mode === "reset") {
      const code = html.indexOf('aria-label="Verification code"');
      const resend = html.indexOf('Resend verification code');
      const submit = html.lastIndexOf(action);
      assert.ok(code >= 0 && code < resend && resend < submit, mode);
    }
    if (mode === "signin") assert.doesNotMatch(html, /Resend email verification code/);
    if (mode === "reset") {
      assert.doesNotMatch(html, /aria-label="(?:New password|Confirm password)"/);
      assert.match(html, /If an account exists for this email/);
    }
    if (mode === "signin") {
      assert.doesNotMatch(html, /role="checkbox"|Terms and Conditions/i);
      assert.match(html, /Consumer Health Data Privacy Policy/);
    }
  }
});

test("a direct reset link without a valid email goes to forgot password", () => {
  for (const params of [{}, { email: "not-an-email" }]) {
    const html = render("reset", params);
    assert.match(html, /data-redirect="\/forgot-password"/);
    assert.doesNotMatch(html, /<input\b/);
  }
});


test("forgot-password resend shows a countdown with the code field still available", () => {
  const params = { email: "test@example.test", resendAfter: String(Date.now() + 60_000) };
  const html = render("reset", params);
  assert.match(html, /Please wait (?:[1-5]?\d|60) seconds before requesting another code/);
  assert.match(html, /aria-label="Verification code"/);
  assert.match(html, /Verify code/);
  assert.doesNotMatch(html, /Change email address/);
  assert.match(render("reset", { ...params, resendAfter: "0" }), /Resend verification code/);
});
