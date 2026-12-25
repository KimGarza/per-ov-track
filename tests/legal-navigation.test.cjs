const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const React = require("react");
const {
  StackRouter,
} = require("../node_modules/expo-router/build/react-navigation/routers/StackRouter.js");

function load(file, dependencies, append = "") {
  const exports = {};
  const source = fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  vm.runInNewContext(
    ts.transpileModule(source + append, {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText,
    {
      exports,
      require(name) {
        if (name.endsWith("/diagnostics")) return { reportError() {} };
        if (name === "@/src/services/entryRoute") return load("src/services/entryRoute.ts", {});
        if (Object.hasOwn(dependencies, name)) return dependencies[name];
        if (name === "react" || name === "react/jsx-runtime")
          return require(name);
        throw new Error(`Unexpected dependency: ${name}`);
      },
    },
  );
  return exports;
}

function layout(
  session,
  canEnter,
  consent = { termsAccepted: true, accountPending: false },
) {
  const placeholder = () => null;
  const Stack = Object.assign(
    function Stack() {
      return null;
    },
    { Screen: () => null, Protected: () => null },
  );
  const auth = {
    useAuth: () => ({ ready: true, session, profile: null, ...consent }),
    AuthProvider: placeholder,
  };
  const theme = {
    useAppTheme: () => ({ theme: { colors: {}, statusBar: "dark" } }),
    AppThemeProvider: placeholder,
  };
  const module = load(
    "src/app/_layout.tsx",
    {
      "@/src/providers/SyncProvider": { SyncProvider: placeholder },
      "@/src/providers/SubscriptionProvider": {
        useSubscription: () => ({ canEnter }),
        SubscriptionProvider: placeholder,
      },
      "react-native-gesture-handler": { GestureHandlerRootView: placeholder },
      "expo-status-bar": { StatusBar: placeholder },
      "expo-font": {},
      "expo-router": {
        Stack,
        DefaultTheme: { colors: {} },
        ThemeProvider: placeholder,
      },
      "@/src/providers/AuthProvider": auth,
      "react-native": {},
      "@/components/AccountPreferencesSync": {},
      "@/components/CycleDataProvider": {},
      "@/components/ThemeProvider": theme,
      "@/components/FaithBackdrop": { FaithBackdrop: placeholder },
      "@/constants/Theme": {},
      "expo-splash-screen": { preventAutoHideAsync() {} },
      "react-native-reanimated": {},
    },
    "\nexports.testNavigation = RootLayoutNav;",
  );
  const tree = module.testNavigation();
  const children = React.Children.toArray(tree.props.children);
  const stack = children.flatMap(child => React.Children.toArray(child.props.children))
    .find(child => child.type === Stack);
  const names = [];
  const redirects = new Map();
  function visit(children) {
    React.Children.forEach(children, (child) => {
      if (child.type === Stack.Protected) {
        if (child.props.guard) visit(child.props.children);
        else React.Children.forEach(child.props.children, screen => {
          redirects.set(screen.props.name, child.props.redirectTo);
        });
      } else if (child.type === Stack.Screen) names.push(child.props.name);
    });
  }
  visit(stack.props.children);
  return { names, redirects, initialRouteName: module.unstable_settings.anchor };
}

test("signing in sends the removed sign-in route directly to the first eligible screen", () => {
  const before = layout(null, false);
  for (const [session, canEnter, consent, destination] of [
    [{}, false, { termsAccepted: true, accountPending: true }, "account-check"],
    [{}, false, { termsAccepted: false, accountPending: false }, "terms-consent"],
    [{ namePromptPending: true }, false, { termsAccepted: true, accountPending: false }, "preferred-name"],
    [{}, false, undefined, "subscribe"],
    [{}, true, undefined, "subscribe"],
  ]) {
    const after = layout(session, canEnter, consent);
    const router = StackRouter({ initialRouteName: after.initialRouteName });
    const state = router.getStateForDeclaredRoutes({
      key: "root", routeKeySeq: 0, index: -1, routeNames: [],
      routes: [], type: "stack", stale: false,
    }, before.names);
    const signedOut = router.getStateForAction(
      state,
      { type: "REPLACE", payload: { name: "sign-in" } },
      { routeNames: before.names, routeParamList: {}, routeGetIdList: {} },
    ).state;
    assert.equal(after.redirects.get("sign-in"), destination);
    const signedIn = router.getStateForDeclaredRoutes(signedOut, after.names, {
      name: after.redirects.get("sign-in"),
      redirect: true,
    });
    assert.equal(signedIn.routes[signedIn.index].name, destination);
  }
});

test("protected content routes send signed-out users to welcome and locked users to the paywall", () => {
  const signedOut = layout(null, false);
  const locked = layout({ idToken: "test" }, false);
  for (const name of ["(tabs)", "modal", "cloud-check"]) {
    assert.equal(signedOut.redirects.get(name), "welcome");
    assert.equal(locked.redirects.get(name), "subscribe");
    assert.ok(!locked.names.includes(name));
  }
});

test("unknown routes keep signed-out and locked users in the access flow", () => {
  for (const session of [null, { idToken: "test" }]) {
    const { default: NotFound } = load("src/app/+not-found.tsx", {
      "expo-router": { Redirect: () => null },
      "@/components/SurfacePage": {},
      "react-native": { StyleSheet: { create: styles => styles } },
      "@/components/ThemeProvider": { useAppTheme: () => ({ theme: {} }) },
      "@/components/Themed": {},
      "@/src/providers/SubscriptionProvider": { useSubscription: () => ({ canEnter: false }) },
      "@/src/providers/AuthProvider": { useAuth: () => ({ session, termsAccepted: !!session }) },
    });
    assert.equal(NotFound().props.href, session ? "/subscribe" : "/welcome");
  }
});

test("entry retains the signed-in access check; legal pages stay accessible signed in or out", () => {
  for (const session of [null, { idToken: "test" }]) {
    const routes = layout(session, false).names;
    assert.ok(routes.includes("privacy"));
    assert.ok(routes.includes("consumer-health-privacy"));
    assert.ok(routes.includes("terms"));
    assert.ok(!routes.includes("(tabs)"));
    const { default: Entry } = load("src/app/index.tsx", {
      "expo-router": { Redirect: () => null },
      "@/src/providers/AuthProvider": {
        useAuth: () => ({ session, termsAccepted: !!session }),
      },
    });
    assert.equal(Entry().props.href, session ? "/subscribe" : "/welcome");
  }
});

test("legal routes offer Back with history and an entry-route exit on direct links", () => {
  for (const hasHistory of [false, true]) {
    const calls = [];
    const dependencies = {
      "expo-router": {
        Stack: { Screen: "screen" },
        router: {
          canGoBack: () => hasHistory,
          back: () => calls.push("back"),
          replace: (href) => calls.push(href),
        },
      },
      "react": { ...React, useState: initial => [initial, () => {}] },
      "react-native": { ScrollView: "scroll", Pressable: "button", View: "view", Text: "text" },
      "react-native-safe-area-context": { SafeAreaView: "safe-area" },
      "./Themed": { Text: "text" },
      "./LegalContent": { LegalContent: "legal" },
      "./PrivacyNotices": { PrivacyNotice: "privacy-notice" },
      "./ThemeProvider": { useAppTheme: () => ({ styles: {}, theme: { colors: {}, spacing: {} } }) },
    };
    const surface = load("components/SurfacePage.tsx", {
      ...dependencies, "./FaithBackdrop": { VelvetSurface: () => null },
    });
    const modal = load("components/ModalCloseButton.tsx", dependencies);
    const { LegalPage } = load("components/LegalPage.tsx", {
      ...dependencies, "./SurfacePage": surface, "./ModalCloseButton": modal,
    });
    for (const [file, terms, health] of [
      ["privacy", false, false],
      ["terms", true, false],
      ["consumer-health-privacy", false, true],
    ]) {
      const route = load(`src/app/${file}.tsx`, {
        "@/components/LegalPage": { LegalPage },
      });
      const element = route.default();
      const content = element.type(element.props);
      const [screen, viewer] = React.Children.toArray(content.props.children);
      assert.equal(screen.props.options.headerShown, false);
      const [controls, scroll] = React.Children.toArray(viewer.type(viewer.props).props.children);
      const header = controls.type(controls.props);
      const [backElement, closeElement] = React.Children.toArray(header.props.children);
      const back = backElement.type(backElement.props);
      const close = closeElement.type(closeElement.props);
      const policy = scroll.props.children;
      assert.equal(policy.type, terms ? "legal" : "privacy-notice");
      if (!terms) assert.equal(policy.props.health, health);
      assert.equal(back.props.children.props.children, "← Back");
      assert.equal(close.props.accessibilityLabel, "Close document");
      back.props.onPress();
      close.props.onPress();
      const destination = hasHistory ? "back" : "/";
      assert.deepEqual(calls.splice(0), [destination, destination]);
    }
  }
});

test("missing required consent and unknown account verification cannot expose tracking or the optional questionnaire", () => {
  const missing = layout({ idToken: "test" }, true, {
    termsAccepted: false,
    accountPending: false,
  }).names;
  assert.ok(missing.includes("terms-consent"));
  assert.ok(!missing.includes("(tabs)"));
  assert.ok(!missing.includes("cycle-intro"));
  const unknown = layout({ idToken: "test" }, true, {
    termsAccepted: false,
    accountPending: true,
  }).names;
  assert.ok(unknown.includes("account-check"));
  assert.ok(!unknown.includes("terms-consent"));
  assert.ok(!unknown.includes("(tabs)"));
  assert.ok(!unknown.includes("cycle-intro"));
});
