/* global __dirname */
const assert = require("node:assert/strict");
const { test } = require("node:test");
const fs = require("node:fs");
const vm = require("node:vm");
const ts = require("typescript");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const path = require("node:path");
const cycleSource = fs.readFileSync(
  path.join(__dirname, "../utils/cycle.ts"),
  "utf8",
);
const cycle = {};
vm.runInNewContext(
  ts.transpileModule(cycleSource, {
    compilerOptions: { module: ts.ModuleKind.CommonJS },
  }).outputText,
  { exports: cycle, Date },
);
function render(day, { data, starts = [], saveDay = async () => {}, onClose = () => {},
  markSaved = () => {}, onButton = () => {}, onSaveError = () => {} } = {}) {
  const styles = new Proxy({}, { get: () => ({}) });
  const text = ({ children }) => React.createElement("span", null, children);
  const view = ({ children }) => React.createElement("div", null, children);
  const button = ({ children, accessibilityLabel, disabled, onPress }) => {
    onButton({ children, disabled, onPress });
    return React.createElement("button", { "aria-label": accessibilityLabel, disabled }, children);
  };
  const loadComponent = file => {
    const output = {};
    const source = fs.readFileSync(path.join(__dirname, "../components", file), "utf8");
    vm.runInNewContext(ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
    }).outputText, { exports: output, Date, require: dependency });
    return output;
  };
  const dependency = (name) => {
        if (name === "./CheckInCycleFields") return loadComponent("CheckInCycleFields.tsx");
        if (name === "./CheckInWellbeingFields") return loadComponent("CheckInWellbeingFields.tsx");
        if (name === "./Themed") return { Text: text };
        if (name === "./DecisionDialog") return { DecisionDialog: () => null };
        if (name === "./ThemedInput") return { ThemedInput: ({ value, accessibilityLabel, editable }) => React.createElement("textarea", { "aria-label": accessibilityLabel, defaultValue: value, disabled: editable === false }) };
        if (name === "@/utils/onboarding") return { pregnancyReportForDay: () => undefined, pregnancyReportLabels: () => [] };
        if (name === "./PregnancyIcons") return { PregnancyStatusIcon: () => null, PregnancyTestIcon: () => null, PregnancyIcon: () => null };
        if (name === "./DayPregnancySummary") return loadComponent("DayPregnancySummary.tsx");
        if (name === "./PregnancyMenu") return { PregnancyMenu: () => null };
        if (name === "@/utils/menstrualPregnancySave") return { pregnancyEndTarget: () => undefined };
        if (name === "@/utils/pregnancyEdits") return { applyPregnancyEdit: () => ({}), pregnancyStatusForDay: () => undefined };
        if (name === "@/utils/cycleAnchors") return { isAtypicalEntry: () => undefined, menstrualPregnancyConfirmation: () => undefined };
        if (name === "@/utils/predictionActions") return { addPredictionExclusion: () => [] };
        if (name === "./PeriodTiming") return loadComponent("PeriodTiming.tsx");
        if (name === "./FieldBox") return { FieldButton: button };
        if (name === "./DateSelection") return loadComponent("DateSelection.tsx");
        if (name === "./DatePickerDialog") return { DatePickerField: ({ label, value }) =>
          React.createElement("button", { "aria-label": label }, value ?? label) };
        if (name === "react" || name === "react/jsx-runtime")
          return require(name);
        if (name === "@/src/services/sync/engine") return { DraftResetError: class extends Error {} };
        if (name === "./DraftReview") return { DraftReview: () => null };
        if (name.endsWith("/diagnostics")) return { userError: error => { onSaveError(error); return "Could not save"; } };
        if (name.endsWith("/cycleModel"))
          return {
            cycleContext: () => ({ starts }),
            recentCycleDay: (_d, _c, day, today) =>
              cycle.daysBetween(day, today) <= 6,
          };
        if (name === "./useToday")
          return { useToday: () => cycle.dateKey(new Date()) };
        if (name === "@/hooks/useRecordDraft")
          return {
            useRecordDraft: (_key, record) => ({
              value: record,
              setValue: () => {},
              ready: true,
              error: "",
              conflicted: false,
              commitGuard: () => undefined,
              pendingCommit: () => undefined,
              markSaved,
              reset: async () => {},
            }),
          };
        if (name === "react-native")
          return {
            Platform: { OS: "web" },
            View: view,
            ScrollView: view,
            Pressable: button,
            TextInput: ({ value, accessibilityLabel, editable }) =>
              React.createElement("textarea", {
                "aria-label": accessibilityLabel,
                defaultValue: value,
                disabled: editable === false,
              }),
          };
        if (name === "./CycleMarkers") return { FlowerMarker: () => null, DropMarker: () => null };
        if (name === "expo-symbols") return { SymbolView: () => null };
        if (name.endsWith("/Themed")) return { Text: text };
        if (name.endsWith("/cycle")) return cycle;
        if (name.endsWith("/faith")) return { holidayFor: () => null };
        if (name.endsWith("/checkIn"))
          return {
            moodOptions: ["Calm", "Happy", "Tired", "Emotional", "Anxious"],
            symptomOptions: ["Cramps", "Headache", "Bloating", "Fatigue"],
            hasSymptom: () => false,
          };
        if (name === "./ThemeProvider")
          return {
            EntryTone: ({ children }) =>
              React.createElement(React.Fragment, null, children),
            useAppTheme: () => ({
              styles,
              theme: {
                colors: {},
                fonts: {},
                forms: { flowerSize: 52 },
                spacing: {},
                layout: { touchTarget: 44 },
              },
            }),
          };
        if (name === "./CycleDataProvider")
          return {
            useCycleData: () => ({
              ready: true,
              saveDay,
              onboarding: {},
              data: data ?? {
                days: { "2000-01-01": "menstrual" },
                journal: {
                  "2000-01-01": {
                    mood: "Happy",
                    symptoms: "Cramps",
                    notes: "Saved past notes",
                  },
                },
              },
            }),
          };
        if (name === "./EditSheet")
          return {
            EditSheet: ({ title, eyebrow, children, footer }) =>
              React.createElement(
                "section",
                null,
                title,
                eyebrow,
                children,
                footer,
              ),
          };
        if (name === "./ActionButton") return { ActionButton: button };
        if (name === "./EntryControls")
          return {
            FormSectionHeading: ({ title }) => text({ children: title }),
            Encouragement: () => text({ children: "A little encouragement" }),
            FlowerMood: () => null,
          };
        if (name === "./CycleOptions") return { CycleOptions: () => null };
        throw Error(name);
  };
  const exports = loadComponent("DayEditor.tsx");
  return renderToStaticMarkup(
    React.createElement(exports.DayEditor, { day, onClose }),
  );
}
test("past day opens read-only with saved values and an Edit action", () => {
  const html = render("2000-01-01");
  assert.match(html, /Past day · viewing/);
  assert.match(html, /Saved past notes/);
  assert.match(html, /Edit/);
  assert.match(html, /<textarea[^>]*disabled/);
  assert.doesNotMatch(html, /Save check-in|Save changes/);
  for (const label of ["Menstrual", "Ovulation", "Symptoms", "Calm", "Anxious"])
    assert.ok(html.includes(label));
});
test("today opens directly in the shared check-in form without encouragement and with Save check-in", () => {
  const html = render(cycle.dateKey(new Date()));
  for (const text of [
    "Menstrual",
    "Ovulation",
    "Neither",
    "Symptoms",
    "Cramps",
    "Mood",
    "Calm",
    "Happy",
    "Tired",
    "Emotional",
    "Anxious",
    "A little space for your thoughts",
    "Save check-in",
  ])
    assert.ok(html.includes(text), text);
  assert.match(html, /<textarea/);
  assert.doesNotMatch(html, /A little encouragement/);
});

test("future days show a forecast state without editing controls", () => {
  const html = render("2099-01-01");
  assert.match(html, /You can log this day when it arrives/);
  assert.match(html, /No cycle forecast for this day/);
  assert.doesNotMatch(
    html,
    /textarea|Your cycle on this day|Menstrual|Ovulation|Save check-in|✎ Edit/,
  );
});
test("a recent past day opens for immediate editing", () => {
  const html = render(cycle.addDays(cycle.dateKey(new Date()), -2));
  assert.doesNotMatch(html, /Past day · viewing|✎ Edit/);
  assert.match(html, /Save check-in/);
});


test("a last-day check-in shows the recorded start and offers a date picker instead of free text", () => {
  const day = cycle.dateKey(new Date());
  const start = cycle.addDays(day, -3);
  const html = render(day, { data: { days: { [day]: "menstrual" }, journal: {}, observations: {
    [day]: { kind: "menstrual", bleedingType: "period", flow: "normal", periodPosition: "end", periodStart: start },
  } } });
  assert.match(html, /This period started \(optional\)/);
  assert.match(html, /Change start date/);
  assert.doesNotMatch(html, /<textarea[^>]*This period started/);
});

test("successful check-ins close today's and recent past editors; failures keep the editor open", async () => {
  const today = cycle.dateKey(new Date());
  for (const [day, fails] of [[today, false], [cycle.addDays(today, -2), false], [today, true]]) {
    const events = [];
    let press;
    const failure = new Error("save failed");
    render(day, {
      data: { days: {}, journal: {} },
      onButton: ({ children, onPress, disabled }) => {
        if (typeof children === "string" && children.includes("Save check-in")) {
          assert.equal(!!disabled, false);
          press = onPress;
        }
      },
      saveDay: async savedDay => {
        assert.equal(savedDay, day);
        events.push("save");
        if (fails) throw failure;
      },
      markSaved: () => events.push("marked"),
      onClose: () => events.push("close"),
      onSaveError: error => { assert.equal(error, failure); events.push("error"); },
    });
    assert.equal(typeof press, "function");
    press();
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(events, fails ? ["save", "error"] : ["save", "marked", "close"]);
  }
});
