const { test } = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const ts = require("typescript");
const { readFileSync } = require("node:fs");
const js = ts.transpileModule(readFileSync("hooks/useOverlayHistory.ts", "utf8"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS },
}).outputText;

function harness() {
  const slots = [];
  let cursor = 0, index = 0, listener, stopped;
  const entries = [{ id: "home" }];
  const queued = [];
  const browser = {
    location: { href: "https://example.test/" },
    history: {
      get state() { return entries[index]; },
      pushState(state) { entries.splice(index + 1); entries.push(state); index++; },
      go(delta) {
        index += delta;
        stopped = false;
        listener({ stopImmediatePropagation() { stopped = true; } });
      },
    },
    addEventListener(name, callback) { if (name === "popstate") listener = callback; },
  };
  const exports = {};
  vm.runInNewContext(js, {
    exports, window: browser,
    requestAnimationFrame(callback) { queued.push(callback); },
    require(name) {
      if (name === "react-native") return { Platform: { OS: "web" } };
      return {
        createContext() { return {}; },
        useContext() { return undefined; },
        useId() { return "test-overlay"; },
        useRef(value) {
          const slot = cursor++;
          return slots[slot] ??= { current: value };
        },
        useLayoutEffect(effect, deps) {
          const slot = cursor++;
          if (slots[slot] && deps.every((v, i) => v === slots[slot].deps[i])) return;
          slots[slot] = { deps, cleanup: effect() };
        },
      };
    },
  });
  let depth = 0, guard = false;
  const render = next => {
    depth = next; cursor = 0;
    exports.useOverlayHistory(depth, () => { if (!guard) render(depth - 1); });
  };
  return {
    render,
    guard(value) { guard = value; },
    back() { browser.history.go(-1); for (const callback of queued.splice(0)) callback(); },
    get depth() { return depth; },
    get index() { return index; },
    get stopped() { return stopped; },
    get route() { return browser.history.state.id; },
  };
}

test("browser Back walks nested overlays before leaving home, and an edit guard restores its entry", () => {
  const app = harness();
  app.render(3);
  assert.equal(app.index, 3);
  assert.equal(app.route, "home");
  app.back();
  assert.equal(app.depth, 2);
  assert.equal(app.index, 2);
  assert.equal(app.stopped, true);
  app.guard(true);
  app.back();
  assert.equal(app.depth, 2);
  assert.equal(app.index, 2);
  app.guard(false);
  app.back();
  app.back();
  assert.equal(app.index, 0);
  assert.equal(app.depth, 0);
});
