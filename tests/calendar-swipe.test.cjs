const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const React = require("react");
test("calendar cards use a spaced stride and keep the destination in place until the keyed month commits", () => {
  const exports = {};
  const events = {};
  let springConfig, complete;
  let changes = 0;
  let refIndex = 0;
  const refs = [];
  let stateIndex = 0;
  const animated = { value: 0, setValue(value) { this.value = value; }, stopAnimation() {} };
  const Pan = () => {
    const gesture = {};
    for (const name of ["enabled", "activeOffsetX", "failOffsetY", "runOnJS"]) gesture[name] = () => gesture;
    for (const name of ["onStart", "onUpdate", "onFinalize"]) gesture[name] = fn => { events[name] = fn; return gesture; };
    return gesture;
  };
  vm.runInNewContext(ts.transpileModule(readFileSync("components/CalendarSwipeArea.tsx", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText, { exports, require(name) {
    if (name === "react/jsx-runtime") return require(name);
    if (name === "react") return {
      useState: () => [stateIndex++ === 0 ? 360 : animated, () => {}],
      useRef: initial => refs[refIndex++] ?? (refs[refIndex - 1] = { current: initial }),
      useLayoutEffect: fn => fn(), useMemo: fn => fn(),
    };
    if (name === "react-native") return { Platform: { OS: "android" }, View: "view",
      Animated: { View: "animated", spring: (_value, config) => ({ start: callback => { springConfig = config; complete = callback; } }) } };
    if (name === "react-native-gesture-handler") return { Gesture: { Pan }, GestureDetector: "detector" };
    throw Error(name);
  } });
  const props = { page: "2027-01", previous: "DEC", next: "FEB", children: "JAN",
    onNext: () => changes++, onPrevious: () => changes-- };
  const outer = exports.CalendarSwipeArea(props);
  assert.equal(outer.key, "2027-01");
  assert.equal(exports.CalendarSwipeArea({ ...props, page: "2027-02" }).key, "2027-02");
  const tree = outer.type(outer.props);
  const track = tree.props.children.props.children;
  assert.equal(track.props.children[0].props.style.left, -372);
  assert.equal(track.props.children[2].props.style.left, 372);
  events.onStart();
  events.onUpdate({ translationX: -340 });
  events.onFinalize({ translationX: -340, velocityX: -100 }, true);
  assert.equal(springConfig.toValue, -372);
  animated.value = springConfig.toValue;
  complete({ finished: true });
  assert.equal(changes, 1);
  assert.equal(animated.value, -372);
  events.onStart();
  events.onFinalize({ translationX: -340, velocityX: -100 }, true);
  assert.equal(changes, 1);
});
