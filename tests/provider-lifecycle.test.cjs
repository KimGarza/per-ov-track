const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm"),
  fs = require("node:fs"),
  ts = require("typescript");
function harness(file, modules) {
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
  const exports = {},
    timers = [],
    foreground = [];
  let monotonic = 100;
  const context = {
    exports,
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
      name.endsWith("/diagnostics")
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
const session = {
  idToken: "token",
  accessToken: "access",
  expiresAt: 9999999999,
};
function subscriptionFixture() {
  let reply = async () => ({
    active: true,
    subscriptionActive: true,
    accessKind: "subscription",
    planPromptSeen: true,
    expiresAt: "2099-01-01T00:00:00Z",
    serverNow: new Date().toISOString(),
  });
  let cacheFails = false;
  class ApiError extends Error {}
  const h = harness("src/providers/SubscriptionProvider.tsx", (name) => {
    if (name.includes("offlineAccess"))
      return {
        deviceId: async () => "device",
        cacheOffline: async () => {
          if (cacheFails) throw Error("disk");
        },
        clearOffline: async () => {},
        readOffline: async () => null,
      };
    if (name.endsWith("/auth"))
      return {
        decodeProfile: () => ({ sub: "one" }),
        refreshSession: async () => session,
      };
    if (name.endsWith("/billing"))
      return { billingUnavailableReason: () => true };
    if (name.endsWith("/AuthProvider")) return { useAuth: () => ({ session }) };
    if (name.endsWith("/api")) return { ApiError, apiGet: () => reply() };
    if (name.includes("developmentAccess"))
      return { isDevelopmentBrowser: () => false };
    if (name.includes("subscriptionAccess"))
      return { resolveSubscriptionAccess: (_, f) => f() };
    throw Error(name);
  });
  return {
    ...h,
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
function authFixture({ lookup, grant, refresh = async () => session, save = async () => {} }) {
  return harness("src/providers/AuthProvider.tsx", (name) => {
    if (name.includes("offlineAccess"))
      return { clearOffline: async () => {}, readOffline: async () => grant };
    if (name.includes("accountSession")) return { initializeAccount: lookup };
    if (name.endsWith("/api")) return {};
    if (name.endsWith("/cognito")) return {};
    if (name.endsWith("/billing")) return {};
    if (name === "expo-web-browser") return { maybeCompleteAuthSession() {} };
    if (name === "expo-auth-session") return {};
    if (name.endsWith("/auth"))
      return {
        loadSession: async () => session,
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
