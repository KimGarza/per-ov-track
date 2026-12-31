const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm"),
  fs = require("node:fs"),
  ts = require("typescript");
function harness(file, modules, { native = {}, env = {} } = {}) {
  const slots = [];
  let cursor = 0,
    pending = [];
  const same = (a, b) =>
    a && b && a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  const react = {
    createContext: () => ({ Provider: "provider" }),
    useContext: () => {},
    useState(initial) {
      const i = cursor++;
      if (!(i in slots))
        slots[i] = typeof initial === "function" ? initial() : initial;
      return [
        slots[i],
        (v) => {
          slots[i] = typeof v === "function" ? v(slots[i]) : v;
        },
      ];
    },
    useRef(initial) {
      const i = cursor++;
      return (slots[i] ??= { current: initial });
    },
    useMemo(fn, deps) {
      const i = cursor++;
      if (!slots[i] || !same(slots[i].deps, deps))
        slots[i] = { deps, value: fn() };
      return slots[i].value;
    },
    useCallback(fn, deps) {
      return react.useMemo(() => fn, deps);
    },
    useEffect(fn, deps) {
      const i = cursor++;
      if (!slots[i] || !same(slots[i].deps, deps)) {
        const old = slots[i];
        slots[i] = { deps };
        pending.push(() => {
          old?.cleanup?.();
          slots[i].cleanup = fn();
        });
      }
    },
  };
  react.useLayoutEffect = react.useEffect;
  const exports = {},
    timers = [],
    foreground = [];
  let monotonic = 100;
  const context = {
    exports,
    process: { env },
    Date,
    performance: { now: () => monotonic },
    setTimeout: (fn, ms) => {
      timers.push({ fn, ms });
      return timers.length;
    },
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    Promise,
    console,
    require: (name) =>
      name.endsWith("/useDevShortcut") ? { useDevShortcut: () => ({ open: false, tapProps: {} }) }
      : name.endsWith("/developmentAccess") ? { usesLocalBillingSimulation: () => false }
      : name.endsWith("/diagnostics")
        ? { reportError() {} }
        : name === "react"
          ? react
          : name === "react/jsx-runtime"
            ? {
                jsx: (type, props) => ({ type, props }),
                jsxs: (type, props) => ({ type, props }),
              }
            : name === "react-native"
              ? {
                  AppState: {
                    currentState: "active",
                    addEventListener: (_, fn) => {
                      foreground.push(fn);
                      return { remove() {} };
                    },
                  },
                  Platform: { OS: "android" },
                  useWindowDimensions: () => ({ width: 390, height: 844, scale: 1, fontScale: 1 }),
                  ...native,
                }
              : modules(name),
  };
  vm.runInNewContext(
    ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        jsx: ts.JsxEmit.ReactJSX,
      },
    }).outputText,
    context,
  );
  return {
    render(name, ...args) {
      cursor = 0;
      const tree = exports[name](
        ...(args.length ? args : [{ children: null }]),
      );
      for (const f of pending.splice(0)) f();
      return tree?.props?.value ?? tree;
    },
    flush: async () => {
      for (let i = 0; i < 8; i++) await new Promise((r) => setImmediate(r));
    },
    foreground,
    timers,
    setMonotonic: (value) => (monotonic = value),
  };
}

test("Account options preserve the mounted password form on Back and prevent duplicate deletion", async () => {
  const signedOutNotices = [];
  let requests = 0;
  const verificationRequests = [];
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const h = harness("components/AccountContent.tsx", name => {
    if (name.endsWith("/AuthProvider")) return {
      useAuth: () => ({ profile: { sub: "account", email: "user@example.test" },
        session: { idToken: "token" }, signOut: async () => {} }),
    };
    if (name.endsWith("/SubscriptionProvider")) return { useSubscription: () => ({ access: { active: true, accessKind: "free" } }) };
    if (name === "./StoreBillingActions") return { StoreBillingActions: "store-billing-actions" };
    if (name.endsWith("/ThemeProvider")) return { useAppTheme: () => ({ styles: {}, theme: { colors: {}, spacing: { sm: 8, md: 16, lg: 24 } } }) };
    if (name.endsWith("/SyncProvider")) return { useSync: () => ({ store: null }) };
    if (name.endsWith("/ActionButton")) return { ActionButton: "action" };
    if (name.endsWith("/auth")) return { hasRecentAuthentication: () => true, setSignedOutNotice: message => signedOutNotices.push(message) };
    if (name.endsWith("/api")) return {
      ApiError: class extends Error {},
      apiPost: async (path, body) => {
        verificationRequests.push({ path, body });
        return path.endsWith("/verify") ? { grant: "verified-grant" } : { sent: true };
      },
      apiDelete: (path, options) => {
        assert.equal(path, "/users/me");
        assert.equal(options.body.grant, "verified-grant");
        requests += 1;
        return pending;
      },
    };
    if (name === "./AuthFields") return { AuthField: "auth-field" };
    if (name === "./PasswordReset") return { AccountPasswordReset: "password-reset" };
    if (name === "./PanelNavigationGuard") return { usePanelNavigationGuard: () => () => () => {} };
    if (name.includes("sync/engine")) return { removeAccountStore: async () => {} };
    if (name === "@react-native-async-storage/async-storage") return { default: { removeItem: async () => {}, multiRemove: async () => {} }, __esModule: true };
    if (name === "expo-secure-store") return { deleteItemAsync: async () => {} };
    if (name === "expo-router") return { router: { replace() {} } };
    return {};
  }, {
    native: { View: "view", Text: "text", Pressable: "pressable" },
    env: { EXPO_PUBLIC_API_URL: "https://api.example.test" },
  });
  const render = section => h.render("AccountContent", { section, onNavigate() {} });
  const locate = (node, check) => {
    if (Array.isArray(node)) return node.map(child => locate(child, check)).find(Boolean);
    if (!node || typeof node !== "object") return undefined;
    if (check(node)) return node;
    return locate(node.props?.children, check);
  };
  const passwordForm = section => locate(render(section), node => node.type === "password-reset");
  assert.equal(passwordForm("password").props.visible, true);
  assert.equal(passwordForm("account-options").props.visible, false);
  assert.equal(passwordForm("password").props.visible, true);
  const action = label => locate(render("delete-account"), node => node.type === "action" && node.props.children === label)?.props;
  const deletionElements = node => {
    if (Array.isArray(node)) return node.flatMap(deletionElements);
    if (!node || typeof node !== "object") return [];
    return [node, ...deletionElements(node.props?.children)];
  };
  const initialDeletion = deletionElements(render("delete-account"));
  const detailsIndex = initialDeletion.findIndex(node => node.type?.name === "AccountDeletionDetails");
  const agreementIndex = initialDeletion.findIndex(node => node.props?.accessibilityRole === "checkbox");
  assert.ok(detailsIndex >= 0 && detailsIndex < agreementIndex, "Deletion details precede agreement");
  assert.equal(action("Send verification code").disabled, true);
  assert.equal(action("Confirm delete account"), undefined);
  locate(render("delete-account"), node => node.props?.accessibilityRole === "checkbox").props.onPress();
  assert.equal(action("Send verification code").disabled, false);
  action("Send verification code").onPress();
  await h.flush();
  assert.equal(verificationRequests[0].path, "/users/me/deletion-verification/start");
  const codeField = () => locate(render("delete-account"), node => node.type === "auth-field").props;
  assert.equal(action("Verify code").disabled, true);
  assert.equal(action("Resend verification code"), undefined, "Resend is a text link, not a second large button");
  const resend = locate(render("delete-account"), node =>
    node.type === "pressable" && node.props?.accessibilityRole === "button" &&
    node.props?.children?.props?.children === "Resend verification code");
  assert.ok(resend);
  assert.equal(action("Verify code").style.marginLeft, "auto");
  codeField().onChange("12345678");
  action("Verify code").onPress();
  await h.flush();
  assert.equal(verificationRequests[1].path, "/users/me/deletion-verification/verify");
  assert.equal(verificationRequests[1].body.code, "12345678");
  const first = action("Confirm delete account");
  first.onPress();
  first.onPress();
  assert.equal(requests, 1);
  assert.equal(action("Deleting account…").disabled, true);
  finish({ deleted: true, appleDisconnectRequired: true });
  await h.flush();
  assert.match(signedOutNotices.join(" "), /account was deleted/);
  assert.match(signedOutNotices.join(" "), /account\.apple\.com.*Sign in with Apple/);
});

const session = {
  idToken: "token",
  accessToken: "access",
  expiresAt: 9999999999,
};
function subscriptionFixture(offlineGrant = null) {
  let reply = async () => ({
    active: true,
    subscriptionActive: true,
    accessKind: "subscription",
    planPromptSeen: true,
    expiresAt: "2099-01-01T00:00:00Z",
    serverNow: new Date().toISOString(),
  });
  let cacheFails = false;
  class ApiError extends Error {
    constructor(status, reason, message) {
      super(message);
      this.status = status;
      this.reason = reason;
    }
  }
  const h = harness("src/providers/SubscriptionProvider.tsx", (name) => {
    if (name.includes("offlineAccess"))
      return {
        deviceId: async () => "device",
        cacheOffline: async () => {
          if (cacheFails) throw Error("disk");
        },
        clearOffline: async () => {},
        readOffline: async () => offlineGrant,
      };
    if (name.endsWith("/auth"))
      return {
        decodeProfile: () => ({ sub: "one" }),
        refreshSession: async () => session,
      };
    if (name.endsWith("/billing"))
      return { billingUnavailableReason: () => true, billingTestMode: () => null };
    if (name.endsWith("/AuthProvider")) return { useAuth: () => ({ session }) };
    if (name.endsWith("/api")) return { ApiError, apiGet: () => reply() };
    if (name.includes("subscriptionAccess")) {
      const accessExports = {};
      vm.runInNewContext(
        ts.transpileModule(fs.readFileSync("src/services/subscriptionAccess.ts", "utf8"), {
          compilerOptions: { module: ts.ModuleKind.CommonJS },
        }).outputText,
        { exports: accessExports },
      );
      return accessExports;
    }
    throw Error(name);
  });
  return {
    ...h,
    ApiError,
    setReply: (f) => (reply = f),
    failCache: () => (cacheFails = true),
  };
}
test("foreground verification preserves active navigation until the result arrives; confirmed expiry locks it", async () => {
  const h = subscriptionFixture();
  h.render("SubscriptionProvider");
  await h.flush();
  assert.equal(h.render("SubscriptionProvider").canEnter, true);
  let release;
  h.setReply(() => new Promise((r) => (release = r)));
  h.foreground.at(-1)("active");
  await h.flush();
  assert.equal(h.render("SubscriptionProvider").canEnter, true);
  release({
    active: false,
    expiresAt: null,
    serverNow: new Date().toISOString(),
  });
  await h.flush();
  assert.equal(h.render("SubscriptionProvider").canEnter, false);
});
test("offline-cache write failure cannot invalidate an online entitlement and long timers do not expire early", async () => {
  const h = subscriptionFixture();
  h.failCache();
  h.render("SubscriptionProvider");
  await h.flush();
  assert.equal(h.render("SubscriptionProvider").canEnter, true);
  const timer = h.timers.find((x) => x.ms === 2147483647);
  assert.ok(timer);
  timer.fn();
  assert.equal(h.render("SubscriptionProvider").canEnter, true);
});
test("unavailable billing locks access and retains the server-provided billing identity for checkout", async () => {
  const h = subscriptionFixture();
  h.setReply(async () => ({
    active: false,
    accessKind: "none",
    expiresAt: null,
    billingVerificationUnavailable: true,
    billingId: "billing-account",
  }));
  h.render("SubscriptionProvider");
  await h.flush();
  const result = h.render("SubscriptionProvider");
  assert.equal(result.canEnter, false);
  assert.equal(result.status, "error");
  assert.equal(result.access.billingId, "billing-account");
});
test("a billing HTTP 503 shows the locked error state even with a cached offline grant", async () => {
  const h = subscriptionFixture({
    active: true,
    expiresAt: "2099-01-01T00:00:00Z",
    subscriptionActive: true,
  });
  h.setReply(async () => { throw new h.ApiError(503, "http", "Unavailable"); });
  h.render("SubscriptionProvider");
  await h.flush();
  const result = h.render("SubscriptionProvider");
  assert.equal(result.canEnter, false);
  assert.equal(result.status, "error");
  assert.equal(result.access, null);
});
function authFixture({ forget = async () => {}, lookup, grant, refresh = async () => session, save = async () => {}, emailSignIn, stored = session, recordTermsAcceptance }) {
  return harness("src/providers/AuthProvider.tsx", (name) => {
    if (name === "expo-crypto") return { randomUUID: () => "login-id" };
    if (name.endsWith("/journalCrypto")) return { forgetJournalKey: forget };
    if (name.includes("offlineAccess"))
      return { clearOffline: async () => {}, readOffline: async () => grant };
    if (name.includes("accountSession")) return { initializeAccount: lookup, recordTermsAcceptance };
    if (name.endsWith("/api")) return { apiPost: async () => {}, onSessionRejected: () => () => {} };
    if (name.endsWith("/cognito")) return { emailSignIn };
    if (name.endsWith("/billing")) return { clearBillingIdentity: async () => {} };
    if (name === "expo-web-browser") return { maybeCompleteAuthSession() {}, openAuthSessionAsync: async () => {} };
    if (name === "expo-auth-session") return {};
    if (name.endsWith("/auth"))
      return {
        loadSession: async () => stored,
        setSignedOutNotice() {},
        invalidateSessions() {},
        revokeSession: async () => {},
        authConfig: () => ({ clientId: 'test', logoutEndpoint: 'https://example.test/logout' }),
        refreshSession: refresh,
        saveSession: save,
        decodeProfile: () => ({ sub: "one" }),
      };
    throw Error(name);
  });
}
test("failed startup account lookup remains unknown rather than incorrectly requiring terms", async () => {
  const h = authFixture({
    lookup: async () => {
      throw Error("offline");
    },
    grant: null,
  });
  h.render("AuthProvider");
  await h.flush();
  const value = h.render("AuthProvider");
  assert.equal(value.ready, true);
  assert.equal(value.accountPending, true);
  assert.equal(value.termsAccepted, false);
  assert.ok(value.accountError);
});
test("a rejected stored token clears the session and returns to sign-in", async () => {
  const saved = [];
  const h = authFixture({
    lookup: async () => { throw Object.assign(Error("expired"), { status: 401 }); },
    grant: { termsAccepted: true },
    save: async value => saved.push(value),
  });
  h.render("AuthProvider");
  await h.flush();
  const value = h.render("AuthProvider");
  assert.equal(value.ready, true);
  assert.equal(value.session, null);
  assert.equal(value.accountPending, false);
  assert.deepEqual(saved, [null]);
});

test("valid signed offline acceptance restores returning users; actual missing consent stays required", async () => {
  const h = authFixture({
    lookup: async () => {
      throw Error("offline");
    },
    grant: { termsAccepted: true },
  });
  h.render("AuthProvider");
  await h.flush();
  assert.equal(h.render("AuthProvider").termsAccepted, true);
  assert.equal(h.render("AuthProvider").accountPending, false);
  const missing = authFixture({
    lookup: async () => ({ user: { id: "account" }, termsAccepted: false }),
    grant: null,
  });
  missing.render("AuthProvider");
  await missing.flush();
  const value = missing.render("AuthProvider");
  assert.equal(value.termsAccepted, false);
  assert.equal(value.accountPending, false);
});

test("an existing access deadline still expires while a foreground verification is waiting", async () => {
  const h = subscriptionFixture();
  h.setReply(async () => ({
    active: true,
    subscriptionActive: true,
    planPromptSeen: true,
    expiresAt: new Date(Date.now() + 1000).toISOString(),
    serverNow: new Date().toISOString(),
  }));
  h.render("SubscriptionProvider");
  await h.flush();
  assert.equal(h.render("SubscriptionProvider").canEnter, true);
  const expiry = h.timers.find((x) => x.ms > 0 && x.ms <= 1000);
  assert.ok(expiry);
  let release;
  h.setReply(() => new Promise((r) => (release = r)));
  h.foreground.at(-1)("active");
  await h.flush();
  h.setMonotonic(2100);
  expiry.fn();
  assert.equal(h.render("SubscriptionProvider").canEnter, false);
  release({ active: false, expiresAt: null });
  await h.flush();
});

function draftFixture() {
  let store = null;
  const writes = [];
  const h = harness("hooks/useRecordDraft.ts", (name) => {
    if (name.endsWith("/AuthProvider"))
      return { useAuth: () => ({ profile: { sub: "one" } }) };
    if (name.endsWith("/SyncProvider")) return { useSync: () => ({ store }) };
    if (name.endsWith("/engine"))
      return {
        saveDraft: async (...args) => writes.push(args),
        discardDraft: async () => {},
      };
    throw Error(name);
  });
  return { ...h, writes, setStore: (v) => (store = v) };
}
test("untouched forms hydrate when records arrive, while active drafts survive remote updates without manual review", async () => {
  const h = draftFixture();
  const blank = { notes: "" },
    saved = { notes: "from cloud" };
  h.render("useRecordDraft", "check-in:2026-11-01", blank, false);
  h.setStore({ generation: 0 });
  h.render("useRecordDraft", "check-in:2026-11-01", saved, true);
  let value = h.render("useRecordDraft", "check-in:2026-11-01", saved, true);
  assert.equal(value.value.notes, "from cloud");
  value.setValue({ notes: "my draft" });
  value = h.render(
    "useRecordDraft",
    "check-in:2026-11-01",
    { notes: "new on other device" },
    true,
  );
  assert.equal(value.value.notes, "my draft");
  assert.equal(value.conflicted, false);
  assert.doesNotThrow(value.assertUnchanged);
  await value.keepDraft();
  assert.equal(
    h.render(
      "useRecordDraft",
      "check-in:2026-11-01",
      { notes: "new on other device" },
      true,
    ).conflicted,
    false,
  );
});
test("late draft hydration never overwrites new typing; skipped questionnaire metadata does not create a clinical conflict", () => {
  const h = draftFixture();
  const initial = {
    cycleLength: 28,
    periodLength: 5,
    questionnaireStatus: "partial",
  };
  let value = h.render("useRecordDraft", "cycle-profile", initial, true);
  value.setValue({ ...initial, cycleLength: 31 });
  value = h.render(
    "useRecordDraft",
    "cycle-profile",
    { ...initial, questionnaireStatus: "skipped" },
    true,
  );
  assert.equal(value.conflicted, false);
  assert.equal(value.value.cycleLength, 31);
  const support = draftFixture();
  support.render("useRecordDraft", "support", { message: "" }, true);
  support.setStore({
    generation: 0,
    drafts: {
      support: { value: { message: "previous draft" }, base: { message: "" } },
    },
  });
  support.render("useRecordDraft", "support", { message: "" }, true);
  assert.equal(
    support.render("useRecordDraft", "support", { message: "" }, true).value
      .message,
    "previous draft",
  );
  const typing = draftFixture();
  value = typing.render("useRecordDraft", "support", { message: "" }, true);
  value.setValue({ message: "new typing" });
  typing.setStore({
    generation: 0,
    drafts: {
      support: { value: { message: "older draft" }, base: { message: "" } },
    },
  });
  assert.equal(
    typing.render("useRecordDraft", "support", { message: "" }, true).value
      .message,
    "new typing",
  );
});

test("an explicit online account denial cannot fall back to cached offline consent", async () => {
  const h = authFixture({
    lookup: async () => {
      throw Object.assign(Error("denied"), { status: 403 });
    },
    grant: { termsAccepted: true },
  });
  h.render("AuthProvider");
  await h.flush();
  const value = h.render("AuthProvider");
  assert.equal(value.termsAccepted, false);
  assert.equal(value.accountPending, true);
});

function introFixture({
  ready = true,
  cloudChecked = true,
  status = "active",
  onboarding = {},
  store = { hydrated: true },
} = {}) {
  const routes = [],
    drafts = [];
  const h = harness("src/app/cycle-intro.tsx", (name) => {
    if (name === "expo-router")
      return {
        Redirect: "redirect",
        router: { replace: (href) => routes.push(href) },
      };
    if (name === "react-native-safe-area-context")
      return { SafeAreaView: "safe" };
    if (name.endsWith("/AuthProvider"))
      return { useAuth: () => ({ profile: { sub: "one" } }) };
    if (name.endsWith("/SubscriptionProvider"))
      return { useSubscription: () => ({ status }) };
    if (name.endsWith("/SyncProvider")) return { useSync: () => ({ store }) };
    if (name.endsWith("/engine"))
      return { saveDraft: async (...args) => drafts.push(args) };
    if (name.endsWith("/CycleDataProvider"))
      return {
        useCycleData: () => ({ ready, cloudChecked, onboarding, error: "" }),
      };
    if (name.endsWith("/CycleProfile")) return { CycleProfile: "profile" };
    if (name.endsWith("/ThemeProvider"))
      return { useAppTheme: () => ({ styles: {} }) };
    if (name.endsWith("/Themed")) return { Text: "text" };
    if (name.endsWith("/ActionButton")) return { ActionButton: "button" };
    throw Error(name);
  });
  return { ...h, routes, drafts };
}
function nodes(tree) {
  return [
    tree,
    ...[tree?.props?.children]
      .flat(Infinity)
      .filter((v) => v && typeof v === "object")
      .flatMap(nodes),
  ];
}
test("the removed questionnaire never blocks any signed-in entry path", () => {
  for (const options of [
    {},
    { ready: false, cloudChecked: false, store: { generation: 0 } },
    { onboarding: { completed: true } },
    { status: "locked" },
  ])
    assert.equal(
      introFixture(options).render("default").props.href,
      "/subscribe",
    );
});

function deferred() {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
}

test("an in-flight foreground refresh cannot restore signed-out account state", async () => {
  const renewal = deferred();
  const saves = [];
  let refreshes = 0;
  const h = authFixture({
    lookup: async () => ({ user: { account_subject: "first" }, termsAccepted: true }),
    refresh: async () => ++refreshes === 1 ? session : renewal.promise,
    save: async value => saves.push(value),
  });
  h.render("AuthProvider");
  await h.flush();
  const current = h.render("AuthProvider");
  assert.equal(current.profile.sub, "first");
  h.foreground.at(-1)("active");
  assert.equal(refreshes, 2);
  await current.signOut();
  renewal.resolve({ ...session, idToken: "late-refresh", accountSubject: "first" });
  await h.flush();

  const signedOut = h.render("AuthProvider");
  assert.equal(signedOut.session, null);
  assert.equal(signedOut.profile, null);
  assert.equal(signedOut.termsAccepted, false);
  assert.equal(saves.at(-1), null);
});

test("late account initialization cannot overwrite a newer sign-in", async () => {
  const oldLookup = deferred();
  const lookupStarted = deferred();
  const saves = [];
  const h = authFixture({
    stored: null,
    emailSignIn: async email => ({ ...session, idToken: email }),
    lookup: async token => {
      if (token === "first@example.test") {
        lookupStarted.resolve();
        return oldLookup.promise;
      }
      return { user: { account_subject: "second" }, termsAccepted: true };
    },
    save: async value => saves.push(value.idToken),
  });
  const auth = h.render("AuthProvider");
  const first = auth.signInWithEmail("first@example.test", "Pass!123");
  await lookupStarted.promise;
  await auth.signInWithEmail("second@example.test", "Pass!123");
  oldLookup.resolve({ user: { account_subject: "first" }, termsAccepted: false });
  await first;

  const current = h.render("AuthProvider");
  assert.equal(current.session.idToken, "second@example.test");
  assert.equal(current.profile.sub, "second");
  assert.equal(current.termsAccepted, true);
  assert.deepEqual(saves, ["second@example.test"]);
});

function recoveryFormFixture() {
  class AuthenticationError extends Error {
    constructor(code, message) {
      super(message);
      this.code = code;
    }
  }
  const validation = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync("utils/authValidation.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports: validation });
  const replacements = [];
  const savedTerms = [];
  const completions = [];
  const requests = [];
  const signIns = [];
  let clearCount = 0;
  let failSend = false;
  const h = harness("components/AuthForm.tsx", name => {
    if (name.endsWith("/publishedTerms")) {
      const document = { version: "2026-12-02", effectiveDate: "December 2, 2026", sections: [["Terms", "Sample terms."]] };
      return { usePublishedTerms: () => ({ document }), prelaunchTerms: document };
    }
    if (name.endsWith("/AuthProvider")) return { useAuth: () => ({
      signInWithEmail: async (...args) => {
        signIns.push(args);
        throw Error("Account initialization failed");
      },
    }) };
    if (name.endsWith("/passwordRecovery")) return {
      createRecoveryAttempt: () => ({
        complete: async (...args) => { completions.push(args); },
        clear: () => { clearCount++; },
      }),
      requestRecoveryCode: async (...args) => {
        requests.push(args);
        if (failSend) throw new AuthenticationError("RecoveryUnavailable", "Could not send code");
        return { requested: true };
      },
    };
    if (name.endsWith("/cognito")) return {
      AuthenticationError,
      createEmailAccount: async () => { throw new AuthenticationError("UsernameExistsException"); },
    };
    if (name.endsWith("/authValidation")) return validation;
    if (name.endsWith("/api")) return { ApiError: class extends Error {} };
    if (name === "expo-router") return {
      useLocalSearchParams: () => ({}),
      router: { replace: value => replacements.push(value) },
    };
    if (name === "@react-native-async-storage/async-storage") return {
      setItem: async (...args) => savedTerms.push(args),
    };
    if (name === "./ThemeProvider") return { useAppTheme: () => ({ styles: {}, theme: { colors: {} } }) };
    return {};
  });
  const tree = () => h.render("AuthForm", { mode: "signup" });
  const findIn = (predicate, node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      for (const child of node) {
        const match = findIn(predicate, child);
        if (match) return match;
      }
      return;
    }
    return predicate(node.props ?? {}) ? node.props : findIn(predicate, node.props?.children);
  };
  const find = predicate => findIn(predicate, tree());
  const field = label => find(props => props.label === label && props.onChange);
  const action = label => find(props => props.label === label && props.onPress);
  const start = async () => {
    field("Email").onChange("first@example.test");
    field("Create password").onChange("Good!123");
    field("Confirm password").onChange("Good!123");
    find(props => props.accessibilityRole === "checkbox").onPress();
    action("Create account").onPress();
    await h.flush();
  };
  return { start, field, action, flush: h.flush, replacements, savedTerms, completions, requests, signIns,
    setSendFailure: value => { failSend = value; }, clears: () => clearCount };
}

test("a failed signup recovery resend preserves the code entry and can be retried", async () => {
  const form = recoveryFormFixture();
  await form.start();
  form.field("Verification code").onChange("12345678");
  form.setSendFailure(true);
  form.action("Resend verification code").onPress();
  await form.flush();
  assert.equal(form.field("Verification code").value, "12345678");
  assert.equal(form.clears(), 0);
  assert.equal(form.action("Resend verification code").disabled, false);
  form.setSendFailure(false);
  form.action("Resend verification code").onPress();
  await form.flush();
  assert.equal(form.requests.length, 3);
  assert.equal(form.field("Verification code").value, "");
  assert.equal(form.clears(), 1);
});

test("editing the signup email clears the previous recovery attempt", async () => {
  const form = recoveryFormFixture();
  await form.start();
  form.field("Verification code").onChange("12345678");
  form.field("Email").onChange("second@example.test");
  assert.equal(form.clears(), 1);
  assert.ok(form.action("Create account"));
  form.action("Create account").onPress();
  await form.flush();
  assert.deepEqual(form.requests.at(-1), ["second@example.test", "signup"]);
  assert.equal(form.field("Verification code").value, "");
});

test("password enrollment falls back to sign-in if automatic sign-in fails", async () => {
  const form = recoveryFormFixture();
  await form.start();
  form.field("Verification code").onChange("12345678");
  form.action("Verify email").onPress();
  await form.flush();
  assert.deepEqual(form.completions, [["first@example.test", "12345678", "Good!123", "signup"]]);
  assert.deepEqual(form.signIns, [["first@example.test", "Good!123", "2026-12-02"]]);
  assert.deepEqual(form.savedTerms, [["crimson:terms-pending:first@example.test", "2026-12-02"]]);
  assert.equal(form.replacements.length, 1);
  assert.equal(form.replacements[0].pathname, "/sign-in");
  assert.match(form.replacements[0].params.notice, /^Password saved/);
  assert.equal(form.action("Verify email"), undefined);
});

test("failed terms persistence leaves consent pending and allows a successful retry", async () => {
  const tokens = [];
  let accepted = false;
  const h = authFixture({
    lookup: async () => ({ user: { id: "account" }, termsAccepted: false }),
    recordTermsAcceptance: async token => {
      tokens.push(token);
      return accepted;
    },
  });
  h.render("AuthProvider");
  await h.flush();
  assert.equal(h.render("AuthProvider").termsAccepted, false);

  await assert.rejects(h.render("AuthProvider").acceptTerms(), /acceptance could not be confirmed/);
  assert.equal(h.render("AuthProvider").termsAccepted, false);
  assert.equal(h.render("AuthProvider").session.idToken, session.idToken);

  accepted = true;
  await h.render("AuthProvider").acceptTerms();
  assert.equal(h.render("AuthProvider").termsAccepted, true);
  assert.deepEqual(tokens, [session.idToken, session.idToken]);
});

test("journal drafts keep the selected font on the same text as an incoming edit moves it", () => {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(fs.readFileSync("utils/journalFormatting.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, { exports });
  const reconcile = exports.reconcileJournalDraft;
  const h = draftFixture();
  const key = "diary:2026-11-01";
  const style = { font: "theme", ink: "text", highlight: "none" };
  const initial = { entry: "abcd", format: { ...style, pages: { 2: { title: "title", entry: "page" } } } };
  const mark = { start: 0, end: 2, font: "DancingScript" };
  h.render("useRecordDraft", key, initial, true, reconcile).setValue({
    entry: "abcd", format: { ...initial.format, entryFonts: [mark],
      pages: { 2: { ...initial.format.pages[2], titleFonts: [mark] } } },
  });
  const remote = { entry: "ZZabcd", format: { ...initial.format, dated: true,
    pages: { 2: { title: "New title", entry: "remote page text" } } } };
  h.render("useRecordDraft", key, remote, true, reconcile);
  const result = h.render("useRecordDraft", key, remote, true, reconcile).value;
  assert.equal(result.entry, "ZZabcd");
  assert.equal(result.entry.slice(result.format.entryFonts[0].start, result.format.entryFonts[0].end), "ab");
  assert.equal(result.format.dated, true);
  const second = result.format.pages[2];
  assert.equal(second.entry, "remote page text");
  assert.equal(second.title.slice(second.titleFonts[0].start, second.titleFonts[0].end), "ti");
});

test("sign-out removes the canonical journal key even for a linked login", async () => {
  const removed = [];
  const h = authFixture({
    lookup: async () => ({ user: { account_subject: "canonical" }, termsAccepted: true }),
    forget: async account => removed.push(account),
  });
  h.render("AuthProvider");
  await h.flush();
  const auth = h.render("AuthProvider");
  await auth.signOut();
  await h.flush();
  assert.deepEqual(removed, ["canonical"]);
  assert.equal(h.render("AuthProvider").session, null);
});

test("account switching hides the old sync snapshot and ignores its delayed reply", async () => {
  let account = "first";
  let canEnter = true;
  let completeSync;
  const stores = Object.fromEntries(["first", "second"].map(sub => [sub, {
    device: sub, documents: { [sub]: true }, drafts: {}, pending: [], conflicts: {}, hydrated: true,
  }]));
  const h = harness("src/providers/SyncProvider.tsx", name => {
    if (name === "./AuthProvider") return { useAuth: () => ({
      profile: account ? { sub: account } : null,
      session: account ? { idToken: account } : null, termsAccepted: true,
    }) };
    if (name === "./SubscriptionProvider") return { useSubscription: () => ({ canEnter }) };
    if (name === "expo-network") return { addNetworkStateListener: () => ({ remove() {} }) };
    if (name === "@react-native-async-storage/async-storage") return { __esModule: true, default: { getItem: async () => null } };
    if (name.endsWith("/sync/engine")) return {
      load: async sub => stores[sub],
      subscribe: () => () => {},
      synchronize: async () => new Promise(resolve => { completeSync = resolve; }),
    };
    return {};
  }, { env: { EXPO_PUBLIC_API_URL: "https://api.example.test" } });
  const render = () => h.render("SyncProvider");
  assert.equal(render().store, null);
  await h.flush();
  const first = render();
  assert.equal(first.store.device, "first");
  const pending = first.retry();
  await h.flush();
  canEnter = false;
  account = null;
  assert.equal(render().store, null, "sign-out hides cached records immediately");
  account = "second";
  assert.equal(render().store, null, "the next account never renders the previous snapshot");
  await h.flush();
  assert.equal(render().store.device, "second");
  completeSync({ ...stores.first, device: "stale" });
  await pending;
  assert.equal(render().store.device, "second");
  account = "first";
  assert.equal(render().store, null);
  await h.flush();
  assert.equal(render().store.device, "first");
});

test("installed nonproduction billing immediately submits a session preview, never a store purchase", async () => {
  for (const env of ["dev", "stage"]) for (const platform of ["android", "ios"]) {
    for (const plan of ["monthly", "annual"]) {
      const calls = [];
      const session = { idToken: "signed-in-token" };
      let access = { billingId: "billing-account" };
      const h = harness("components/BillingContent.tsx", name => {
        if (name.endsWith("/AuthProvider")) return { useAuth: () => ({ session }) };
        if (name.endsWith("/SubscriptionProvider")) return { useSubscription: () => ({
          status: access.previewPlan ? "active" : "locked", access,
          refresh: async () => access,
        }) };
        if (name.endsWith("/api")) return { ApiError: class extends Error {}, apiPost: async (path, input, options) => {
          calls.push([path, input.plan, options.token]);
          access = { ...access, previewPlan: input.plan, subscriptionActive: true, active: true };
        } };
        if (name.endsWith("/auth")) return { refreshSession: async () => session };
        if (name.endsWith("/billing")) {
          const forbidden = async () => { throw Error("Native billing must never run in session preview"); };
          return { billingTestMode: () => "session-preview", billingUnavailableReason: () => "session-only",
            billingUnavailableReasons: () => ["session-only"], buyPackage: forbidden, loadBilling: forbidden, reconcileBilling: forbidden, manageBilling: forbidden };
        }
        if (name.endsWith("/billingPlans")) return { packageForPlan: () => undefined,
          plansForPlatform: () => ["monthly", "annual"].map(id => ({id, title:id, price:"$2", period:"month"})) };
        if (name.endsWith("ThemeProvider")) return { useAppTheme: () => ({styles:{},theme:{spacing:{}}}) };
        if (name.endsWith("ActionButton")) return { ActionButton: "action" };
        if (name.endsWith("Themed")) return { Text: "text" };
        if (name.endsWith("HistoryModal")) return { HistoryModal: "modal" };
        if (name.endsWith("LegalPage")) return { LegalViewer: "legal" };
        if (name.endsWith("StoreBillingActions")) return { StoreBillingActions: "store" };
        throw Error(name);
      }, { env: { EXPO_PUBLIC_APP_ENV: env }, native: { Platform: { OS: platform }, View: "view", ActivityIndicator: "indicator" } });
      function elements(n) {
        if (!n || typeof n !== "object") return [];
        if (Array.isArray(n)) return n.flatMap(elements);
        return [n, ...elements(n.props?.children)];
      }
      const tree = h.render("BillingContent", { paywall: true });
      await h.flush();
      const buttons = elements(tree).filter(n => n.type === "action" && Array.isArray(n.props.children) && n.props.children[0] === "Choose ");
      const button = buttons.find(n => n.props.children[1] === plan);
      assert.ok(button, plan);
      assert.equal(button.props.disabled, false);
      button.props.onPress();
      await h.flush();
      assert.deepEqual(calls, [["/billing/dev-preview", plan, "signed-in-token"]]);
      const paid = h.render("BillingContent", { paywall: false });
      assert.equal(elements(paid).filter(n => n.type === "action" && Array.isArray(n.props.children) && n.props.children[0] === "Choose ").length, 0);
    }
  }
});
