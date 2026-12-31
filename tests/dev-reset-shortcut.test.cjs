const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(
  readFileSync('hooks/useDevShortcut.ts', 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS } },
).outputText;

function renderShortcut(platform, { allowed = true, focused = true, installedDevBillingPreview = false, releaseBuild = false } = {}) {
  const listeners = new Map();
  const state = [];
  let cursor = 0;
  let effectRan = false;
  let now = 1000;
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    Date: { now: () => now },
    HTMLElement: class {},
    window: {
      addEventListener: (name, callback) => listeners.set(name, callback),
      removeEventListener: name => listeners.delete(name),
    },
    require(name) {
      if (name === 'react') return {
        useCallback: callback => callback,
        useEffect: callback => { if (!effectRan) { effectRan = true; callback(); } },
        useRef(initial) { return state[cursor++] ??= { current: initial }; },
        useState(initial) {
          const slot = cursor++;
          if (!(slot in state)) state[slot] = initial;
          return [state[slot], value => {
            state[slot] = typeof value === 'function' ? value(state[slot]) : value;
          }];
        },
      };
      if (name === 'react-native') return { Platform: { OS: platform } };
      if (name === 'expo-router') return { useIsFocused: () => focused };
      if (name.endsWith('/developmentAccess')) return { canUseDevShortcuts: optIn => allowed && (!releaseBuild || optIn) };
      throw Error(name);
    },
  });
  function render() {
    cursor = 0;
    return exports.useDevShortcut(true, installedDevBillingPreview);
  }
  assert.equal(render().open, false);
  return { listeners, render, advance: millis => { now += millis; } };
}

test('the shared dev shortcut counts three keypresses only on an eligible focused screen', () => {
  assert.equal(renderShortcut('web', { allowed: false }).listeners.size, 0);
  assert.equal(renderShortcut('web', { focused: false }).listeners.size, 0);
  const app = renderShortcut('web');
  const keydown = app.listeners.get('keydown');
  const press = { ctrlKey: true, shiftKey: true, code: 'Space', repeat: false, preventDefault() {} };
  keydown(press);
  app.advance(1600);
  keydown(press);
  keydown({ ...press, repeat: true });
  keydown(press);
  assert.equal(app.render().open, false);
  keydown(press);
  assert.equal(app.render().open, true);
});

test('mobile counts three taps on whitespace and ignores controls and swipes', () => {
  for (const platform of ['ios', 'android']) {
    const app = renderShortcut(platform);
    const { onTouchStart, onTouchEnd } = app.render().tapProps;
    const event = (target = 1, pageX = 120) => ({
      target, currentTarget: 1, nativeEvent: { touches: [{}], identifier: 0, pageX, pageY: 200, timestamp: 100 },
    });
    onTouchStart(event(2));
    onTouchEnd(event(2));
    onTouchStart(event());
    onTouchEnd(event(1, 150));
    for (let i = 0; i < 2; i++) {
      onTouchStart(event());
      onTouchEnd(event());
    }
    assert.equal(app.render().open, false);
    onTouchStart(event());
    onTouchEnd(event());
    assert.equal(app.render().open, true);
  }
});

test('installed release dev billing preview receives three whitespace taps only when opted in', () => {
  for (const platform of ['ios', 'android']) {
    assert.deepEqual(Object.keys(renderShortcut(platform, { releaseBuild: true }).render().tapProps), []);
    const app = renderShortcut(platform, { releaseBuild: true, installedDevBillingPreview: true });
    const { onTouchStart, onTouchEnd } = app.render().tapProps;
    const event = { target: 1, currentTarget: 1, nativeEvent: { touches: [{}], identifier: 0, pageX: 100, pageY: 100, timestamp: 100 } };
    for (let i = 0; i < 3; i++) { onTouchStart(event); onTouchEnd(event); }
    assert.equal(app.render().open, true);
    assert.deepEqual(Object.keys(renderShortcut(platform, { allowed: false, releaseBuild: true, installedDevBillingPreview: true }).render().tapProps), []);
  }
});
test('same-origin reset only invokes AWS for a verified local request and exact confirmation', async () => {
  const { Readable } = require('node:stream');
  const invocations = [];
  const module = { exports: {} };
  vm.runInNewContext(readFileSync('scripts/dev-reset-middleware.cjs', 'utf8'), {
    __dirname: '/project/scripts',
    module,
    process: { env: { EXPO_PUBLIC_APP_ENV: 'dev' }, execPath: '/bin/node' },
    require(name) {
      if (name !== 'node:child_process') return require(name);
      return {
        execFile(executable, args, options, callback) {
          const invocation = { executable, args, input: undefined };
          invocations.push(invocation);
          return { stdin: { on() {}, end(input) { invocation.input = input; callback(null, 'Dev reset response'); } } };
        },
      };
    },
  });

  async function request(body, overrides = {}) {
    let response;
    const stream = Object.assign(Readable.from([JSON.stringify(body)]), {
      url: '/dev/reset-accounts',
      method: 'POST',
      socket: { remoteAddress: '127.0.0.1' },
      headers: {
        host: 'localhost:8081',
        origin: 'http://localhost:8081',
        'sec-fetch-site': 'same-origin',
        'content-type': 'application/json',
        'x-crimson-dev-reset': '1',
      },
      ...overrides,
    });
    await module.exports.devResetMiddleware(stream, {
      writeHead(status) { response = { status }; },
      end(payload) { response.body = JSON.parse(payload); },
    }, () => { response = { forwarded: true }; });
    return response;
  }

  assert.equal((await request({ confirmation: 'DELETE ALL DEV USERS' }, { url: '/welcome' })).forwarded, true);
  assert.equal((await request({ confirmation: 'DELETE ALL DEV USERS' }, { socket: { remoteAddress: '10.0.0.2' } })).status, 403);
  assert.equal((await request({ confirmation: 'DELETE ALL DEV USERS' }, { headers: { host: 'localhost:8081', origin: 'http://elsewhere.test' } })).status, 403);
  assert.equal((await request({ confirmation: 'wrong' })).status, 400);
  assert.equal(invocations.length, 0);
  assert.equal((await request({ confirmation: 'DELETE ALL DEV USERS' })).status, 200);
  assert.deepEqual(Array.from(invocations[0].args), ['/project/scripts/reset-dev-accounts.mjs']);
  assert.equal(invocations[0].input, 'DELETE ALL DEV USERS\n');
});
