const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { test } = require('node:test');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(
  readFileSync('components/DevAccountReset.web.tsx', 'utf8'),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } },
).outputText;

function renderShortcut(dev, hostname) {
  const listeners = new Map();
  const state = [];
  let index = 0;
  const exports = {};
  vm.runInNewContext(source, {
    exports,
    __DEV__: dev,
    window: {
      location: { hostname },
      addEventListener: (name, callback) => listeners.set(name, callback),
      removeEventListener: name => listeners.delete(name),
    },
    require(name) {
      if (name === 'react') return {
        useEffect: callback => { if (index === state.length) callback(); },
        useState(initial) {
          const slot = index++;
          if (slot === state.length) state.push(initial);
          return [state[slot], value => {
            state[slot] = typeof value === 'function' ? value(state[slot]) : value;
          }];
        },
      };
      if (name === './ThemeProvider') return { useAppTheme: () => ({ styles: {}, theme: { colors: {} } }) };
      if (name === 'react/jsx-runtime') return { jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }) };
      return {};
    },
  });
  function render() {
    index = 0;
    return exports.DevAccountReset();
  }
  assert.equal(render(), null);
  return { listeners, render };
}

test('only localhost dev builds reveal the reset after three distinct Ctrl+Space presses', () => {
  assert.equal(renderShortcut(false, 'localhost').listeners.size, 0);
  assert.equal(renderShortcut(true, 'example.test').listeners.size, 0);
  const app = renderShortcut(true, 'localhost');
  const keydown = app.listeners.get('keydown');
  const press = { ctrlKey: true, code: 'Space', repeat: false, preventDefault() {} };
  keydown(press);
  keydown({ ...press, repeat: true });
  keydown(press);
  assert.equal(app.render(), null);
  keydown(press);
  assert.match(JSON.stringify(app.render()), /Delete all dev users/);
});

test('same-origin reset only invokes AWS for a verified local request and exact confirmation', async () => {
  const { Readable } = require('node:stream');
  const invocations = [];
  const module = { exports: {} };
  vm.runInNewContext(readFileSync('scripts/dev-reset-middleware.cjs', 'utf8'), {
    __dirname: '/project/scripts',
    module,
    process: { env: {}, execPath: '/bin/node' },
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

  assert.equal((await request({ action: 'preview' }, { url: '/welcome' })).forwarded, true);
  assert.equal((await request({ action: 'preview' }, { socket: { remoteAddress: '10.0.0.2' } })).status, 403);
  assert.equal((await request({ action: 'preview' }, { headers: { host: 'localhost:8081', origin: 'http://elsewhere.test' } })).status, 403);
  assert.equal((await request({ action: 'apply', confirmation: 'wrong' })).status, 400);
  assert.equal(invocations.length, 0);
  assert.equal((await request({ action: 'preview' })).status, 200);
  assert.deepEqual(Array.from(invocations[0].args), ['/project/scripts/reset-dev-accounts.mjs', '--current-account']);
  assert.equal((await request({ action: 'apply', confirmation: 'DELETE ALL DEV USERS' })).status, 200);
  assert.equal(invocations[1].args.at(-1), '--apply');
  assert.equal(invocations[1].input, 'DELETE ALL DEV USERS\n');
});
