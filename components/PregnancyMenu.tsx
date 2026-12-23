import { DetailIcon } from "./DetailIcon";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { useAppTheme } from "./ThemeProvider";
import { useCycleData } from "./CycleDataProvider";
import { useToday } from "./useToday";
import { EditSheet } from "./EditSheet";
import { ActionButton } from "./ActionButton";
import { DatePickerField } from "./DatePickerDialog";
import { Text } from "./Themed";
import { addDays, daysBetween, parseDate } from "@/utils/cycle";
import { cycleSchedule } from "@/utils/cycleModel";
import { effectiveTrackingSettings, pregnancyTrackerVisible, resumePregnancyPause } from "@/utils/cycleAnchors";
import { pregnancyReportKey, reportLateDays, type CycleOnboarding, type PregnancyReport, type PregnancyTest, type TrackingPause } from "@/utils/onboarding";
import verses from "@/data/pregnancy-verses.json";

type Stage = "home" | "late" | "test" | "result" | "celebrate" | "details" | "outcome" | "resume";
const active = (s: CycleOnboarding) => s.trackingPauses?.find(p => !p.through);
const replaceActive = (s: CycleOnboarding, next: TrackingPause) => [...(s.trackingPauses ?? []).filter(p => !!p.through && p.from !== next.from), next].sort((a,b) => a.from.localeCompare(b.from));
const dateLabel = (d: string) => parseDate(d).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

export function PregnancyIcon({ color, size = 23 }: { color: string; size?: number }) {
  return <DetailIcon name="carriage" size={size} color={color} />;
}

export function PregnancyMenu({ day, onClose, onOpenTracker, reportMode = false }: { day: string; onClose: () => void; onOpenTracker?: () => void; reportMode?: boolean }) {
  const { data, onboarding, changeTrackingSettings } = useCycleData();
  const { styles: g, theme } = useAppTheme();
  const today = useToday(), effective = effectiveTrackingSettings(data, onboarding, today), existing = active(effective);
  const [selectedReport, setSelectedReport] = useState<string>();
  const key = selectedReport ?? (!reportMode ? existing?.reportKey : undefined) ?? pregnancyReportKey(onboarding, day, true) ?? day;
  const savedReport = onboarding.pregnancyReports?.[key];
  const savedTests = savedReport?.tests ?? (onboarding.pregnancyTests ?? []).filter(t => t.day === key);
  const lateDays = savedReport ? reportLateDays(savedReport, key) : [];
  const late = reportMode ? lateDays.includes(day) : lateDays.length > 0;
  const visibleTests = savedTests.map((test, index) => ({ test, index })).filter(({ test }) => !reportMode || test.day === day);
  const legacyPostpartum = !existing && !onboarding.trackingPauses?.length && (onboarding.postpartum || onboarding.breastfeeding);
  const legacyPregnant = !existing && !onboarding.trackingPauses?.length && (onboarding.pregnant || onboarding.pregnancyIntent === "pregnant");
  const confirmed = existing?.status === "pregnant" || legacyPregnant;
  const postpartum = existing?.status === "postpartum" || legacyPostpartum;
  const [stage, setStage] = useState<Stage>("home");
  const [editingReport, setEditingReport] = useState(reportMode);
  const [result, setResult] = useState<PregnancyTest["result"]>("positive");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [testDay, setTestDay] = useState(day);
  const [testIndex, setTestIndex] = useState<number>();
  const [exitAction, setExitAction] = useState<"keep" | "resolve" | "remove">("keep");
  const [conception, setConception] = useState(existing?.conception ?? "");
  const [dueDate, setDueDate] = useState(existing?.dueDate ?? "");
  const retainedPeriod = cycleSchedule(data, { ...onboarding, trackingPauses: [], pregnant: false, pregnancyIntent: "unsure" }, today).events
    .filter(e => e.kind === "menstrual" && e.day < (existing?.confirmedOn ?? day))
    .filter(e => e.recorded || e.day === onboarding.lastPeriodStart).at(-1)?.day;
  const [lastPeriod, setLastPeriod] = useState(existing ? existing.lastPeriod ?? "" : retainedPeriod ?? "");
  const [outcome, setOutcome] = useState<"ended" | "postpartum">("ended");
  const [outcomeDay, setOutcomeDay] = useState("");
  const unknownOutcome = !outcomeDay;
  const expected = cycleSchedule(data, { ...onboarding, trackingPauses: onboarding.trackingPauses?.filter(p => p.from < day) }, today).events.filter(e => e.kind === "menstrual" && !e.recorded && e.day <= day).at(-1)?.day;
  const [expectedPeriod, setExpectedPeriod] = useState(savedReport?.expectedPeriod ?? expected ?? "");
  const verse = verses[Math.abs(daysBetween("2000-01-01", day)) % verses.length];
  const valid = (value: string, future = false) => {
    if (!value) return true;
    try { parseDate(value); return future || value <= today; } catch { return false; }
  };
  const run = async (change: (settings: CycleOnboarding, effective: CycleOnboarding) => Partial<CycleOnboarding>, next?: Stage | (() => Stage | undefined)) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await changeTrackingSettings((settings, current) => change(settings, effectiveTrackingSettings(current, settings, today))); const destination = typeof next === "function" ? next() : next; if (destination) setStage(destination); else onClose(); }
    catch { setError("Could not save your tracking choice. Please try again."); } finally { setBusy(false); }
  };
  const reportPatch = (s: CycleOnboarding, update: (previous: PregnancyReport) => PregnancyReport) => {
    const legacy = (s.pregnancyTests ?? []).filter(t => t.day === key);
    const previous = s.pregnancyReports?.[key] ?? { reason: legacy.length ? "test" : "late", decision: "keep", tests: legacy, lateDays: [] };
    return { pregnancyReports: { ...s.pregnancyReports, [key]: update(previous) },
      ...(legacy.length ? { pregnancyTests: s.pregnancyTests!.filter(t => t.day !== key) } : {}) };
  };
  const saveReport = (kind: "late" | "test", choice?: "pause" | "pregnant") => {
    if ((kind === "test" && (!testDay || !valid(testDay))) || (kind === "late" && !valid(expectedPeriod)) || day > today) {
      setError("Enter a valid date on or before today."); return;
    }
    const shouldResume = !choice && existing?.status === "pending" && testIndex === undefined;
    void run((s, current) => {
      const old = active(current);
      const allowPause = choice && old?.status !== "pregnant" && old?.status !== "postpartum" && !confirmed && !postpartum && !s.pregnancyReports?.[key]?.resolved;
      const patch = { ...reportPatch(s, previous => {
        const tests = [...(previous.tests ?? [])];
        const days = reportLateDays(previous, key);
        if (kind === "test") {
          if (testIndex !== undefined && tests[testIndex]) tests[testIndex] = { day: testDay, result };
          else tests.push({ day: testDay, result });
        }
        return { ...previous, reason: kind === "late" || days.length ? "late" : "test",
          decision: allowPause ? choice! : previous.decision, tests,
          lateDays: kind === "late" ? [...new Set([...days, day])] : days,
          ...(kind === "late" ? { expectedPeriod: expectedPeriod || undefined } : {}) };
      }), ...(!s.pregnancyReports?.[key] ? { showPregnancyTracker: true } : {}) };
      if (!allowPause || old && old.status !== "pending") return patch;
      const from = old?.from ?? today;
      const pause: TrackingPause = { ...old, from, reportKey: key, status: choice === "pregnant" ? "pregnant" : "pending",
        ...(choice === "pregnant" ? { confirmedOn: today, lastPeriod: retainedPeriod } : {
          frozenThrough: expectedPeriod || undefined,
          frozenSettings: { cycleLength: s.cycleLength, periodLength: s.periodLength, ovulationDay: s.ovulationDay },
        }) };
      const closed = (current.trackingPauses ?? []).flatMap(p => !p.through || p.from >= from ? [] :
        [p.through < from ? p : { ...p, through: addDays(from, -1) }]);
      return { ...patch, trackingPauses: [...closed, pause], pregnant: choice === "pregnant" };
    }, choice === "pregnant" ? "celebrate" : shouldResume ? "resume" : "home");
  };
  const removeLate = () => void run(s => reportPatch(s, previous => ({
    ...previous, lateDays: reportLateDays(previous, key).filter(date => date !== day),
  })), "home");
  const removeTest = (index: number) => void run(s => reportPatch(s, previous => ({
    ...previous, tests: (previous.tests ?? []).filter((_, position) => position !== index),
  })), "home");
  const changeReport = (action: "keep" | "resolve" | "remove", reuseLastCycle: boolean) => void run(s => {
    const reports = { ...s.pregnancyReports };
    if (action === "remove") delete reports[key];
    if (action === "resolve" && reports[key]) reports[key] = { ...reports[key], resolved: true };
    if (action === "keep" && reports[key] && reports[key].decision !== "pregnant") reports[key] = { ...reports[key], decision: "keep" };
    const pause = active(s);
    const affected = !savedReport?.resolved && (!pause || (pause.reportKey ?? pause.from) === key || action === "keep");
    const resumeDay = reuseLastCycle ? today : addDays(today, 1);
    const resume = affected ? resumePregnancyPause(s, action === "keep" && confirmed ? "" : resumeDay, reuseLastCycle) : {};
    if (action !== "remove") return { ...resume, pregnancyReports: reports, ...(action === "resolve" ? { showPregnancyTracker: false } : {}) };
    const pauses = (resume.trackingPauses ?? s.trackingPauses ?? []).map(interval =>
      (interval.reportKey ?? interval.confirmedOn ?? interval.from) === key
        ? { ...interval, reportKey: undefined, conception: undefined, dueDate: undefined, lastPeriod: undefined,
          confirmedOn: undefined, birthDate: undefined, tests: undefined }
        : interval);
    return { ...resume, pregnancyReports: reports, trackingPauses: pauses,
      pregnancyTests: (s.pregnancyTests ?? []).filter(test => test.day !== key) };
  }, "home");
  const chooseExit = (action: "keep" | "resolve" | "remove") => {
    setExitAction(action);
    setStage("resume");
  };
  const saveDetails = () => {
    if (![conception, lastPeriod].every(v => valid(v)) || !valid(dueDate, true) || (dueDate && conception && dueDate < conception) || (conception && lastPeriod && conception < lastPeriod) || (dueDate && lastPeriod && dueDate < lastPeriod)) {
      setError("Please check the dates. Leave any unknown date blank."); return;
    }
    void run((_s, current) => {
      const old = active(current) ?? { from: today, status: legacyPostpartum ? "postpartum" as const : "pregnant" as const };
      return { trackingPauses: replaceActive(current, { ...old, conception: conception || undefined, dueDate: dueDate || undefined, lastPeriod: lastPeriod || undefined }),
        pregnant: old.status === "pregnant" };
    });
  };
  const finish = (estimate: boolean) => {
    if (!unknownOutcome && (!outcomeDay || !valid(outcomeDay) || (existing && outcomeDay < existing.from))) { setError("Choose a date during this pregnancy, on or before today."); return; }
    void run((s, current) => {
      const old = active(current) ?? { from: legacyPregnant && outcomeDay && outcomeDay < today ? outcomeDay : today, status: "pregnant" as const };
      const date = unknownOutcome ? today : outcomeDay;
      const pause: TrackingPause = { ...old, status: outcome, outcomeRecordedOn: today, confirmedOn: old.confirmedOn && old.confirmedOn <= date ? old.confirmedOn : undefined, outcomeDateKnown: !unknownOutcome,
        ...(outcome === "ended" ? { through: date, returnEstimate: estimate && !unknownOutcome, waitForAnchor: true } : { through: undefined, birthDate: unknownOutcome ? undefined : date, waitForAnchor: true }) };
      return { showPregnancyTracker: pregnancyTrackerVisible(s, data), ...(s.pregnancyReports?.[key]
        ? reportPatch(s, previous => ({ ...previous, resolved: true, outcome: outcome === "postpartum" ? "birth" : "ended", decision: "pregnant" })) : {}),
        trackingPauses: replaceActive(current, pause), pregnant: false, postpartum: outcome === "postpartum",
        pregnancyIntent: s.pregnancyIntent === "pregnant" ? "unsure" : s.pregnancyIntent };
    });
  };
  const dateInput = (label: string, value: string, setter: (v: string) => void, options: {
    optional?: boolean; minDate?: string; future?: boolean;
  } = {}) => <DatePickerField label={label} value={value} initialDate={day > today ? today : day} disabled={busy}
    minDate={options.minDate} maxDate={options.future ? undefined : today} optional={options.optional}
    onChange={date => setter(date ?? "")} />;
  const button = (label: string, action: () => void, primary = false) => <ActionButton style={{ flexGrow: 1, maxWidth: "100%" }} disabled={busy} variant={primary ? "primary" : "outline"} onPress={() => { setError(""); action(); }}>{label}</ActionButton>;
  const goBack = () => { setError(""); setStage(stage === "outcome" ? "details" : stage === "result" ? "test" : "home"); };
  const canBack = !["home", "celebrate"].includes(stage);
  const historyDepth = stage === "result" ? 3 : canBack ? 2 : 1;
  const chooseTest = (index?: number) => {
    setTestIndex(index);
    setTestDay(index === undefined ? day : savedTests[index].day);
    setResult(index === undefined ? "positive" : savedTests[index].result);
    setStage("test");
  };
  const atReport = Object.entries(onboarding.pregnancyReports ?? {}).sort(([a], [b]) => b.localeCompare(a));
  return <EditSheet onBack={canBack ? goBack : undefined} historyDepth={historyDepth}
    title={stage === "celebrate" ? "Congratulations" : reportMode ? "Missed period / Possible pregnancy" : "Pregnancy tracking"}
    busy={busy} onClose={stage === "celebrate" ? () => setStage("details") : onClose}>
    <View style={g.stack}>
      {!!error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
      {stage === "home" && <>
        {!reportMode && <Text style={g.body}>{existing?.status === "pending" || confirmed || postpartum
          ? "Cycle predictions are paused." : "Cycle tracking is active."}</Text>}
        {!reportMode && savedReport && <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={[g.caption, { flex: 1 }]}>Report opened {dateLabel(key)} · {savedReport.reason === "late" ? "Missed period" : "Pregnancy test"}</Text>
          {!savedReport.resolved && <Pressable accessibilityRole="button" accessibilityLabel={editingReport ? "Finish editing report" : "Edit pregnancy report"}
            accessibilityState={{ selected: editingReport, disabled: busy }} disabled={busy} onPress={() => setEditingReport(value => !value)} hitSlop={10}>
            <SymbolView name={editingReport ? { ios: "checkmark", android: "check", web: "check" }
              : { ios: "pencil", android: "edit", web: "edit" }} size={20} tintColor={theme.colors.text} />
          </Pressable>}
        </View>}
        {savedReport?.resolved && <Text style={g.label}>{savedReport.outcome === "birth" ? "Baby was born" : savedReport.outcome === "ended" ? "Pregnancy ended" : savedReport.outcome === "cycleResumed" ? "Cycle tracking resumed" : "I’m not pregnant"}</Text>}
        <View style={[g.stack, savedReport?.resolved && { opacity: 0.55 }]}>
          <View style={g.tagRow}>
            {reportMode && !savedReport?.resolved ? button(late ? "✓ I’m late" : "I’m late", late ? removeLate : () => setStage("late"))
              : late && <Text style={g.tagText}>✓ I’m late</Text>}
            {visibleTests.length > 0 && <Text style={g.tagText}>✓ Pregnancy test taken</Text>}
          </View>
          {late && savedReport?.expectedPeriod && <Text style={g.caption}>Expected period · {dateLabel(savedReport.expectedPeriod)}</Text>}
          {[...visibleTests].sort((a, b) => a.test.day.localeCompare(b.test.day) || a.index - b.index).map(({ test, index }) =>
            <View key={index} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <Pressable accessibilityRole="button" disabled={!editingReport || busy || savedReport?.resolved} onPress={() => chooseTest(index)} style={{ flex: 1, minHeight: 42, justifyContent: "center" }}>
                <Text style={g.body}>{dateLabel(test.day)} · {test.result === "unclear" ? "Unclear" : test.result}</Text>
              </Pressable>
              {editingReport && !savedReport?.resolved && <Pressable accessibilityRole="button" accessibilityLabel="Delete pregnancy test" disabled={busy}
                onPress={() => removeTest(index)} hitSlop={8}>
                <SymbolView name={{ ios: "trash", android: "delete_outline", web: "delete_outline" }} size={21} tintColor={theme.colors.danger} />
              </Pressable>}
            </View>)}
          {!savedReport?.resolved && button("+ Add test", () => chooseTest())}
        </View>
        {reportMode && onOpenTracker && pregnancyTrackerVisible(onboarding, data) && button("View pregnancy tracker", onOpenTracker)}
        {!reportMode && (confirmed || postpartum) && (!existing?.reportKey || existing.reportKey === key) &&
          button("Pregnancy details", () => { if (!lastPeriod) setLastPeriod(existing?.lastPeriod ?? ""); setStage("details"); }, true)}
        {!reportMode && button("Hide", () => void run(() => ({ showPregnancyTracker: false })))}
        {!reportMode && !savedReport?.resolved && !!savedReport && !late && button("I’m late", () => setStage("late"))}
        {savedReport && !savedReport.resolved && button("I’m not pregnant", () => chooseExit("resolve"))}
        {savedReport?.resolved && !savedReport.outcome && button("Undo I’m not pregnant", () =>
          void run(s => reportPatch(s, previous => ({ ...previous, resolved: false })), "home"))}
        {savedReport && button("Remove this report", () => chooseExit("remove"))}
        {!reportMode && atReport.filter(([id]) => id !== key).map(([id, report]) =>
          <ActionButton key={id} variant="quiet" onPress={() => { setSelectedReport(id); setEditingReport(false); }}>{dateLabel(id)} · {report.resolved ? "Past report" : "Open report"}</ActionButton>)}
      </>}
      {stage === "late" && <>
        {dateInput("Expected period (optional)", expectedPeriod, setExpectedPeriod, { optional: true })}
        {!confirmed && !postpartum && button("Pause tracking for now", () => saveReport("late", "pause"))}
        {button("Keep tracking", () => saveReport("late"))}
      </>}
      {stage === "test" && <>
        {dateInput("Test date", testDay, setTestDay)}
        <View style={g.tagRow}>
          {(["positive", "negative", "unclear"] as const).map(value => <ActionButton key={value}
            variant={result === value ? "primary" : "outline"} onPress={() => setResult(value)}>
            {value === "positive" ? "Positive" : value === "negative" ? "Negative" : "Unclear / invalid"}
          </ActionButton>)}
        </View>
        {button(testIndex === undefined && !confirmed && !postpartum ? "Continue" : "Save test",
          () => testIndex === undefined && !confirmed && !postpartum ? setStage("result") : saveReport("test"), true)}
      </>}
      {stage === "result" && <>
        {result === "positive" && button("Yes, I’m pregnant", () => saveReport("test", "pregnant"), true)}
        {button("I’m not sure · Pause tracking for now", () => saveReport("test", "pause"))}
        {button("Save result · Keep tracking", () => { setExitAction("keep"); saveReport("test"); })}
      </>}
      {stage === "resume" && <>
        {exitAction === "remove" && <Text style={g.body}>Remove this report and its pregnancy entries?</Text>}
        {onboarding.predictionsEnabled !== false && (existing?.status === "pending" || confirmed && exitAction !== "keep") ? <>
          <Text style={g.body}>How would you like to resume cycle tracking?</Text>
          {button("Continue from last cycle", () => changeReport(exitAction, true))}
          {button("Wait until I log my next cycle", () => changeReport(exitAction, false))}
        </> : button(exitAction === "remove" ? "Remove report" : exitAction === "resolve" ? "I’m not pregnant" : "Keep tracking",
          () => changeReport(exitAction, true), true)}
      </>}
      {stage === "celebrate" && <>
        <Text style={[g.heading, { textAlign: "center" }]}>♡</Text>
        <Text style={g.body}>Wishing you peace and joy on this journey. We&apos;ll pause ordinary cycle predictions for now.</Text>
        <View style={g.card}><Text style={g.body}>{verse.text}</Text><Text style={g.scriptureReference}>{verse.reference} · KJV</Text></View>
        {button("Continue", () => setStage("details"), true)}
      </>}
      {stage === "details" && <>
        <Text style={g.body}>{(existing?.status === "postpartum" || legacyPostpartum) ? "Postpartum tracking · predictions paused" : "Pregnancy tracking is active. We'll hold off on ordinary cycle predictions."}</Text>
        {confirmed && <>
        {dateInput("Conception date (optional)", conception, setConception, { optional: true })}
        {dateInput("Estimated delivery date from your provider (optional)", dueDate, setDueDate, { optional: true, future: true })}
        {dateInput("Last menstrual start (optional)", lastPeriod, setLastPeriod, { optional: true })}
        {lastPeriod && lastPeriod === retainedPeriod && <Text style={g.caption}>
          {data.days[lastPeriod] === "menstrual" ? "Using your logged period start." : "Using your saved cycle start estimate."}
        </Text>}
        {button("Save details", saveDetails, true)}
        </>}
        {existing?.birthDate && <Text style={g.caption}>Birth date · {dateLabel(existing.birthDate)}</Text>}
        {(existing?.status === "postpartum" || legacyPostpartum) ? button("Resume when I log my next cycle", () => void run(s => {
          const p = active(s) ?? { from: today, status: "postpartum" as const };
          return { trackingPauses: replaceActive(s, { ...p, status: "ended", through: today, returnEstimate: false }), postpartum: false, breastfeeding: false, pregnant: false };
        })) : <>
          <View style={g.tagRow}>{button("Baby was born", () => { setOutcome("postpartum"); setOutcomeDay(today); setStage("outcome"); })}
          <ActionButton disabled={busy} leading={<SymbolView name={{ ios: "heart.slash", android: "heart_broken", web: "heart_broken" }} size={20} tintColor={theme.colors.rose} />} onPress={() => { setOutcome("ended"); setOutcomeDay(""); setStage("outcome"); }}>Pregnancy ended</ActionButton></View>
        </>}
      </>}
      {stage === "outcome" && <>
        <Text style={g.body}>{outcome === "ended" ? "We're sorry things didn't go as hoped. You don't need to share any details. Take the time you need." : "Ordinary cycle estimates will remain paused during postpartum tracking."}</Text>
        {dateInput(outcome === "ended" ? "Approximate date pregnancy ended (optional)" : "Birth date (optional)", outcomeDay, setOutcomeDay, { minDate: existing?.from, optional: true })}
        {outcome === "ended" ? <>
          <Text style={g.caption}>After pregnancy loss, a period may return in around 4–8 weeks, but timing varies. Ovulation may happen before the first period. A return estimate is not a fertility prediction.</Text>
          <View style={g.tagRow}>{button("Wait until I log my next cycle", () => finish(false), true)}
          {!unknownOutcome && outcomeDay && valid(outcomeDay) && button(
            "Resume around " + dateLabel(addDays(outcomeDay, 28)) + " (estimated)", () => finish(true))}</View>
        </> : button("Save and pause predictions", () => finish(false), true)}
      </>}

    </View>
  </EditSheet>;
}
