const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const React = require('react');
const { StackRouter } = require('../node_modules/expo-router/build/react-navigation/routers/StackRouter.js');

function load(file, dependencies, append = '') {
  const exports = {};
  const source = fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
  vm.runInNewContext(ts.transpileModule(source + append, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, {
    exports,
    require(name) {
      if (name === 'react' || name === 'react/jsx-runtime') return require(name);
      if (Object.hasOwn(dependencies, name)) return dependencies[name];
      throw new Error(`Unexpected dependency: ${name}`);
    },
  });
  return exports;
}

function layout(session, canEnter) {
  const placeholder = () => null;
  const Stack = Object.assign(function Stack() { return null; }, { Screen: () => null, Protected: () => null });
  const auth = { useAuth: () => ({ ready: true, session, profile: null, termsAccepted: true }), AuthProvider: placeholder };
  const theme = { useAppTheme: () => ({ theme: { colors: {}, statusBar: 'dark' } }), AppThemeProvider: placeholder };
  const module = load('src/app/_layout.tsx', {
    '@/src/providers/SyncProvider': { SyncProvider: placeholder },
    '@/src/providers/SubscriptionProvider': { useSubscription: () => ({ canEnter }), SubscriptionProvider: placeholder },
    'react-native-gesture-handler': { GestureHandlerRootView: placeholder },
    'expo-status-bar': { StatusBar: placeholder },
    'expo-font': {},
    'expo-router': { Stack, DefaultTheme: { colors: {} }, ThemeProvider: placeholder },
    '@/src/providers/AuthProvider': auth,
    'react-native': {},
    '@/components/AccountPreferencesSync': {},
    '@/components/CycleDataProvider': {},
    '@/components/ThemeProvider': theme,
    'expo-splash-screen': { preventAutoHideAsync() {} },
    'react-native-reanimated': {},
  }, '\nexports.testNavigation = RootLayoutNav;');
  const tree = module.testNavigation();
  const stack = React.Children.toArray(tree.props.children).find(child => child.type === Stack);
  const names = [];
  function visit(children) {
    React.Children.forEach(children, child => {
      if (child.type === Stack.Protected) {
        if (child.props.guard) visit(child.props.children);
      } else if (child.type === Stack.Screen) names.push(child.props.name);
    });
  }
  visit(stack.props.children);
  return { names, initialRouteName: stack.props.initialRouteName };
}

test('signing in removes the welcome route and falls back through entry, never privacy', () => {
  for (const canEnter of [false, true]) {
    const before = layout(null, false);
    const after = layout({ idToken: 'test' }, canEnter);
    const options = names => ({ routeNames: names, routeParamList: {}, routeGetIdList: {} });
    const router = StackRouter({ initialRouteName: after.initialRouteName });
    let state = router.getInitialState(options(before.names));
    state = router.getStateForAction(state, { type: 'REPLACE', payload: { name: 'welcome' } }, options(before.names));
    assert.equal(state.routes[state.index].name, 'welcome');
    state = router.getStateForRouteNamesChange(state, { ...options(after.names), routeKeyChanges: [] });
    assert.equal(state.routes[state.index].name, 'index');
    assert.equal(after.names[0], 'index');
    assert.equal(after.names.includes('(tabs)'), canEnter);
    assert.ok(after.names.includes('subscribe'));
  }
});

test('entry retains the signed-in access check; legal pages stay accessible signed in or out', () => {
  for (const session of [null, { idToken: 'test' }]) {
    const routes = layout(session, false).names;
    assert.ok(routes.includes('privacy'));
    assert.ok(routes.includes('terms'));
    assert.ok(!routes.includes('(tabs)'));
    const { default: Entry } = load('src/app/index.tsx', {
      'expo-router': { Redirect: () => null },
      '@/src/providers/AuthProvider': { useAuth: () => ({ session, termsAccepted: !!session }) },
    });
    assert.equal(Entry().props.href, session ? '/subscribe' : '/welcome');
  }
});

test('both legal routes offer Back with history and an entry-route exit on direct links', () => {
  for (const hasHistory of [false, true]) {
    const calls = [];
    const { LegalPage } = load('components/LegalPage.tsx', {
      'expo-router': { router: {
        canGoBack: () => hasHistory,
        back: () => calls.push('back'),
        replace: href => calls.push(href),
      } },
      'react-native': { ScrollView: 'scroll' },
      './ActionButton': { ActionButton: 'button' },
      './LegalContent': { LegalContent: 'legal' },
      './ThemeProvider': { useAppTheme: () => ({ styles: {} }) },
    });
    for (const [file, terms] of [['privacy', false], ['terms', true]]) {
      const route = load(`src/app/${file}.tsx`, { '@/components/LegalPage': { LegalPage } });
      const element = route.default();
      const content = element.type(element.props);
      const [button, policy] = React.Children.toArray(content.props.children);
      assert.equal(policy.props.terms, terms);
      button.props.onPress();
      assert.equal(calls.at(-1), hasHistory ? 'back' : '/');
    }
  }
});
