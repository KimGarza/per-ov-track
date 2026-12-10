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
