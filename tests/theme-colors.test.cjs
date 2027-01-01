const assert = require("node:assert/strict");
const { test } = require("node:test");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");

function load(path, deps = {}) {
  const exports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText, { exports, require: name => deps[name] });
  return exports;
}
const { themes, entryMarkerTones } = load("constants/Theme.ts", {
  "react-native": { Platform: { select: options => options.default }, StyleSheet: { create: styles => styles } },
});
const { mixColor } = load("utils/cycle.ts");
const hex = value => "#" + value.match(/\d+/g).map(x => Number(x).toString(16).padStart(2, "0")).join("").toUpperCase();
const blend = (a, b, t) => hex(mixColor(a, b, t));
const flows = ["spotting", "light", "normal", "heavy"];
const bleeding = (red, index) => blend(red, "#FFF4EF", [0.72, 0.5, 0.23, 0][index]);
const former = {
  grace: { surface: "#ffcbc2", roseWash: "#D5BBB2", rose: "#4a101d", border: "#ae6c61", calendarSurface: "#ffe4c8", calendarInk: "#692230", calendarLuteal: "#E6D5C7", calendarFertile: "#9ECC93", calendarPeriod: "rgb(208, 57, 92)", todayPeriod: "#6E2635" },
  burgundy: { surface: "#F8EBD5", roseWash: "#F4E4CB", rose: "#9F2838", border: "#DDC8AC", calendarSurface: "#FFF0DA", calendarInk: "#35171C", calendarLuteal: "#E2CCB0", calendarFertile: "#b9e09f", calendarPeriod: "rgb(249, 52, 52)", todayPeriod: "#842438" },
  sanctuary: { surface: "#151019", roseWash: "#3D2A3B", rose: "#f0d3ff", border: "#796675", calendarSurface: "#291F2B", calendarInk: "#ffeaf8", calendarLuteal: "#594451", calendarFertile: "rgb(125, 174, 85)", calendarPeriod: "rgb(145, 0, 41)", todayPeriod: "#FFDAEA" },
};

test("independent theme colors preserve former RGB values except explicitly requested Grace changes", () => {
  for (const [name, old] of Object.entries(former)) {
    const c = themes[name].colors;
    assert.equal(c.entryPastSurface, blend(old.surface, old.roseWash, 0.3), name);
    assert.equal(c.entryFutureSurface, blend(old.surface, old.border, 0.22), name);
    assert.equal(c.moodFlowerFill, name === "grace" ? blend(old.roseWash, old.rose, 0.23) : old.roseWash, name);
    assert.equal(c.calendarEstimatedOvulation, name === "grace" ? "#8ed7a2" : blend(old.calendarFertile, old.calendarSurface, 0.1), name);
    assert.equal(c.calendarHistoricalOvulation, blend(old.calendarFertile, "#B39470", 0.1), name);
    assert.equal(c.calendarLutealMoon, name === "grace" ? "#a47772" : blend(old.calendarLuteal, old.calendarInk, 0.35), name);
    assert.equal(c.legendEstimatedLutealMoon, blend(blend(old.calendarLuteal, old.calendarSurface, 0.48), old.calendarInk, 0.35), name);
    assert.equal(c.calendarHistoricalPeriod, blend(old.calendarPeriod, "#B39470", 0.7), name);
    flows.forEach((flow, i) => {
      const expected = name === "burgundy" ? bleeding(old.calendarPeriod, i)
        : name === "sanctuary" && i === 0 ? "#CE6377"
        : i === 3 ? blend(old.calendarPeriod, "#270818", 0.28)
        : blend(old.calendarPeriod, "#FFF4EF", [0.49, 0.25, 0][i]);
      assert.equal(c.calendarPeriodFlow[flow], name === "grace" ? ["#f8647b", "#d9344d", "#af1f35", "#750d1d"][i] : expected, name + " " + flow);
      assert.equal(c.calendarHistoricalPeriodFlow[flow], blend(expected, "#B39470", 0.7), name + " historical " + flow);
      assert.equal(c.otherBleedingFlow[flow], bleeding(old.todayPeriod, i), name + " check-in " + flow);
      assert.equal(c.agendaOtherBleedingFlow[flow], bleeding(old.calendarPeriod, i), name + " agenda " + flow);
    });
  }
  for (const [tone, red] of [["past", "#75614D"], ["future", "#777777"]]) {
    flows.forEach((flow, i) => assert.equal(entryMarkerTones[tone].otherBleedingFlow[flow], bleeding(red, i)));
  }
});

test("Grace & Bloom applies only the requested base color values", () => {
  const expected = {
    background: "#f6a5a4", surface: "#ffbcbc", calendarSurface: "#ffe4c8",
    calendarEdge: "#d30a0a", calendarInterior: "#ffbcbc", text: "#4a101d",
    muted: "#351310", placeholder: "#A4867B", calendarInk: "#4a0e0a",
    calendarLuteal: "#c4c4c4", calendarPeriod: "rgb(189, 44, 63)",
    calendarFertile: "#70b382", fertileMucusOutline: "#395a42", todayFertile: "#7eb48e",
    onBackground: "#280005", backgroundDeep: "#8e2a34", backgroundTopTint: "#f6b1ad80",
  };
  for (const [key, value] of Object.entries(expected)) assert.equal(themes.grace.colors[key], value);
  assert.equal(themes.grace.colors.selectedDateOutline, "#692230");
  const options = themes.grace.colors.viewOptions;
  assert.equal(options.border, "#cd8679");
  assert.equal(options.selected, "#de9090");
  assert.equal(options.action, "#470e0b");
  assert.equal(themes.burgundy.colors.backgroundTopTint, "transparent");
  assert.equal(themes.sanctuary.colors.backgroundTopTint, "transparent");
});
