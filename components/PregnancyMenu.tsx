import { PregnancyStatusIcon, PregnancyTestIcon } from "./PregnancyIcons";
import { ModalCloseButton } from "./ModalCloseButton";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { useAppTheme } from "./ThemeProvider";
import { useCycleData } from "./CycleDataProvider";
import { useToday } from "./useToday";
import { DecisionDialog } from "./DecisionDialog";
import { editLateReport, expectedForLateDay, finishPregnancyReport, isEmptyPossibleReport, lateDateLimits, removeDuplicateLateDays, reportOwnsPossiblePause } from "@/utils/pregnancyReportEdits";
import { EditSheet } from "./EditSheet";
import { ActionButton } from "./ActionButton";
import { DatePickerField } from "./DatePickerDialog";
import { Text } from "./Themed";
import { addDays, daysBetween, parseDate } from "@/utils/cycle";
import { cycleSchedule } from "@/utils/cycleModel";
import { effectiveTrackingSettings, pregnancyTrackerVisible, resumePregnancyPause } from "@/utils/cycleAnchors";
import { pregnancyReportKey, reportLateDays, type CycleOnboarding, type PregnancyReport, type PregnancyTest, type TrackingPause } from "@/utils/onboarding";
import verses from "@/data/pregnancy-verses.json";
export { PregnancyIcon } from "./PregnancyIcons";

type Stage = "home" | "test" | "result" | "celebrate" | "details" | "outcome" | "history" | "archived";
const active = (s: CycleOnboarding) => s.trackingPauses?.find(p => !p.through);
const replaceActive = (s: CycleOnboarding, next: TrackingPause) => [...(s.trackingPauses ?? []).filter(p => !!p.through && p.from !== next.from), next].sort((a,b) => a.from.localeCompare(b.from));
const dateLabel = (d: string) => parseDate(d).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

export function PregnancyMenu({ day, onClose, onOpenTracker, reportMode = false }: { day: string; onClose: () => void; onOpenTracker?: () => void; reportMode?: boolean }) {
  const { data, onboarding, changeTrackingSettings } = useCycleData();
  const { styles: g, theme } = useAppTheme();
  const today = useToday(), effective = effectiveTrackingSettings(data, onboarding, today), existing = active(effective);
  const [selectedReport, setSelectedReport] = useState<string>();
  const key = selectedReport ?? (!reportMode ? existing?.reportKey : undefined) ?? pregnancyReportKey(onboarding, day, true) ?? day;
  const savedReport = onboarding.pregnancyReports?.[key];
  const savedTests = savedReport?.tests ?? (onboarding.pregnancyTests ?? []).filter(t => t.day === key);
  const lateDays = savedReport ? reportLateDays(savedReport, key) : [];
  const [removedLateDays, setRemovedLateDays] = useState<string[]>([]);
  const visibleLateDays = lateDays.filter(date => !removedLateDays.includes(date));
  const late = reportMode ? lateDays.includes(day) : lateDays.length > 0;
  const [removedTests, setRemovedTests] = useState<number[]>([]);
  const visibleTests = savedTests.map((test, index) => ({ test, index }))
    .filter(({ test, index }) => !removedTests.includes(index) && (!reportMode || test.day === day));
  const legacyPostpartum = !existing && !onboarding.trackingPauses?.length && (onboarding.postpartum || onboarding.breastfeeding);
  const legacyPregnant = !existing && !onboarding.trackingPauses?.length && (onboarding.pregnant || onboarding.pregnancyIntent === "pregnant");
  const confirmed = existing?.status === "pregnant" || legacyPregnant;
  const postpartum = existing?.status === "postpartum" || legacyPostpartum;
  const [stage, setStage] = useState<Stage>("home");
  const [editingReport, setEditingReport] = useState(reportMode);
  const [endDialog, setEndDialog] = useState(false);
  const [pendingEdit, setPendingEdit] = useState<((lastCycle: boolean) => void) | null>(null);
  const [result, setResult] = useState<PregnancyTest["result"]>("positive");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [testDay, setTestDay] = useState(day);
  const [testIndex, setTestIndex] = useState<number>();
  const [conception, setConception] = useState(existing?.conception ?? "");
  const [dueDate, setDueDate] = useState(existing?.dueDate ?? "");
  const retainedPeriod = cycleSchedule(data, { ...onboarding, trackingPauses: [], pregnant: false, pregnancyIntent: "unsure" }, today).events
    .filter(e => e.kind === "menstrual" && e.day < (existing?.confirmedOn ?? day))
    .filter(e => e.recorded || e.day === onboarding.lastPeriodStart).at(-1)?.day;
  const [lastPeriod, setLastPeriod] = useState(existing ? existing.lastPeriod ?? "" : retainedPeriod ?? "");
  const [outcome, setOutcome] = useState<"ended" | "postpartum">("ended");
  const [outcomeDay, setOutcomeDay] = useState("");
  const unknownOutcome = !outcomeDay;
  const [lateDraft, setLateDraft] = useState(() => ({
    selected: late, original: reportMode ? (late ? day : undefined) : lateDays.at(-1),
    day: reportMode ? day : lateDays.at(-1) ?? today,
    expected: late && savedReport ? expectedForLateDay(savedReport, reportMode ? day : lateDays.at(-1)!) ?? "" : "",
    pause: reportOwnsPossiblePause(onboarding, key) || savedReport?.decision === "pause",
  }));
  const [lateDirty, setLateDirty] = useState(false);
  const limits = lateDateLimits(data, onboarding, lateDraft.day);
  const editLate = (original?: string) => {
    const reported = reportMode ? day : original ?? today;
    const defaults = lateDateLimits(data, onboarding, reported);
    setLateDraft({ selected: true, original, day: reported,
      expected: (original && savedReport && expectedForLateDay(savedReport, original)) || defaults.suggested,
      pause: reportOwnsPossiblePause(onboarding, key) || savedReport?.decision === "pause" });
    setLateDirty(true);
  };
  const toggleLate = () => {
    if (!lateDraft.selected) { editLate(lateDraft.original); return; }
    setLateDraft({ selected: false, original: lateDraft.original, day: reportMode ? day : today, expected: "", pause: false });
    setLateDirty(true);
  };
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
  const saveTest = (choice?: "pause" | "pregnant") => {
    if ((!testDay || !valid(testDay)) || day > today) {
      setError("Enter a valid date on or before today."); return;
    }
    const shouldResume = !choice && reportOwnsPossiblePause(onboarding, key) && testIndex === undefined;
    const persist = (resumeFromLast: boolean) =>
    void run((s, current) => {
      const old = active(current);
      const allowPause = choice && old?.status !== "pregnant" && old?.status !== "postpartum" && !confirmed && !postpartum && !s.pregnancyReports?.[key]?.resolved;
      const patch = { ...reportPatch(s, previous => {
        const tests = [...(previous.tests ?? [])];
        const days = reportLateDays(previous, key);
        if (testIndex !== undefined && tests[testIndex]) tests[testIndex] = { day: testDay, result };
        else tests.push({ day: testDay, result });
        return { ...previous, reason: days.length ? "late" : "test",
          decision: allowPause ? choice! : shouldResume ? "keep" : previous.decision, tests, lateDays: days,
           };
      }), ...(!s.pregnancyReports?.[key] ? { showPregnancyTracker: true } : {}) };
      if (shouldResume) return { ...resumePregnancyPause(s, resumeFromLast ? today : addDays(today, 1), resumeFromLast), ...patch };
      if (!allowPause || old && old.status !== "pending") return patch;
      const from = old?.from ?? today;
      const pause: TrackingPause = { ...old, from, reportKey: key, status: choice === "pregnant" ? "pregnant" : "pending",
        ...(choice === "pregnant" ? { confirmedOn: today, lastPeriod: retainedPeriod } : {
          frozenThrough: savedReport && lateDays.length ? expectedForLateDay(savedReport, lateDays.at(-1)!) : undefined,
          frozenSettings: { cycleLength: s.cycleLength, periodLength: s.periodLength, ovulationDay: s.ovulationDay },
        }) };
      const closed = (current.trackingPauses ?? []).flatMap(p => !p.through || p.from >= from ? [] :
        [p.through < from ? p : { ...p, through: addDays(from, -1) }]);
      return { ...patch, trackingPauses: [...closed, pause], pregnant: choice === "pregnant" };
    }, choice === "pregnant" ? "celebrate" : "home");
    if (shouldResume) setPendingEdit(() => persist);
    else persist(true);
  };
  const needsResume = reportOwnsPossiblePause(onboarding, key);
  const saveLate = () => {
    if (!lateDirty && !removedTests.length && !removedLateDays.length) { onClose(); return; }
    const expected = lateDraft.expected || limits.suggested;
    if (lateDirty && lateDraft.selected && (!valid(lateDraft.day) ||
        lateDraft.day < addDays(today, -90) && lateDraft.day !== lateDraft.original ||
        !valid(expected) || expected < limits.min || expected > limits.max)) {
      setError("Choose an expected period date within the allowed range.");
      return;
    }
    const update = (previous: PregnancyReport) => {
      let report = removedTests.length ? { ...previous,
        tests: (previous.tests ?? []).filter((_, index) => !removedTests.includes(index)) } : previous;
      for (const date of removedLateDays) report = editLateReport(report, key, date, undefined, "");
      return lateDirty ? editLateReport(report, key, lateDraft.original,
        lateDraft.selected ? lateDraft.day : undefined, expected) : report;
    };
    const removesReport = savedReport && isEmptyPossibleReport(update(savedReport), key) && !confirmed;
    const changesTracking = lateDirty && lateDraft.selected && !confirmed && !postpartum;
    const persist = (lastCycle: boolean) => void run(s => {
      const previous = s.pregnancyReports?.[key];
      if (!lateDraft.selected && !previous && !removedTests.length) return {};
      const patch = reportPatch(s, report => {
        const next = update(report);
        return changesTracking && report.decision !== "pregnant"
          ? { ...next, decision: lateDraft.pause ? "pause" : "keep" } : next;
      });
      const changedDays = [lateDirty ? lateDraft.original : undefined, lateDirty && lateDraft.selected ? lateDraft.day : undefined]
        .filter((day): day is string => !!day);
      patch.pregnancyReports = removeDuplicateLateDays(patch.pregnancyReports, key, [...removedLateDays, ...changedDays]);
      if (!confirmed && isEmptyPossibleReport(patch.pregnancyReports[key], key)) {
        if (previous) return finishPregnancyReport({ ...s, pregnancyReports: patch.pregnancyReports }, key, "delete", today, lastCycle);
        delete patch.pregnancyReports[key];
        return patch;
      }
      if (changesTracking && !lateDraft.pause && reportOwnsPossiblePause(s, key))
        return { ...resumePregnancyPause(s, lastCycle ? today : addDays(today, 1), lastCycle), ...patch };
      if (changesTracking && lateDraft.pause) {
        const old = active(s);
        if (!old || old.status === "pending" && (old.reportKey ?? old.from) === key) {
          return { ...patch, ...(!previous ? { showPregnancyTracker: true } : {}),
            trackingPauses: replaceActive(s, { ...old, from: old?.from ?? today, reportKey: key, status: "pending",
              frozenThrough: expected,
              frozenSettings: { cycleLength: s.cycleLength, periodLength: s.periodLength, ovulationDay: s.ovulationDay } }) };
        }
      }
      return { ...patch, ...(!previous && lateDraft.selected ? { showPregnancyTracker: true } : {}) };
    });
    if (needsResume && (removesReport || changesTracking && !lateDraft.pause)) setPendingEdit(() => persist);
    else persist(true);
  };
  const endReport = (action: "archive" | "delete") => {
    setEndDialog(false);
    const persist = (lastCycle: boolean) => void run(s => finishPregnancyReport(s, key, action, today, lastCycle));
    if (needsResume) setPendingEdit(() => persist);
    else persist(true);
  };
  const resolveReport = () => {
    const persist = (reuseLastCycle: boolean) => void run(s => {
      const pause = active(s);
      const ownsPause = pause && (pause.reportKey ?? pause.from) === key;
      const resumeDay = reuseLastCycle ? today : addDays(today, 1);
      const resume = ownsPause || confirmed && !pause ? resumePregnancyPause(s, resumeDay, reuseLastCycle) : {};
      const reports = { ...(resume.pregnancyReports ?? s.pregnancyReports) };
      if (reports[key]) reports[key] = { ...reports[key], resolved: true };
      return { ...resume, pregnancyReports: reports, showPregnancyTracker: false };
    }, "home");
    if (needsResume || confirmed && onboarding.predictionsEnabled !== false) setPendingEdit(() => persist);
    else persist(true);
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
    optional?: boolean; minDate?: string; maxDate?: string; future?: boolean;
  } = {}) => <DatePickerField label={label} value={value} initialDate={day > today ? today : day} disabled={busy}
    minDate={options.minDate} maxDate={options.future ? undefined : options.maxDate ?? today} optional={options.optional}
    onChange={date => setter(date ?? "")} />;
  const button = (label: string, action: () => void, primary = false) => <ActionButton style={{ flexGrow: 1, maxWidth: "100%" }} disabled={busy} variant={primary ? "primary" : "outline"} onPress={() => { setError(""); action(); }}>{label}</ActionButton>;
  const goBack = () => { setError(""); if (stage === "archived") setSelectedReport(undefined); setStage(stage === "outcome" ? "details" : stage === "result" ? "test" : stage === "archived" ? "history" : "home"); };
  const canBack = !["home", "celebrate"].includes(stage);
  const historyDepth = stage === "result" || stage === "archived" ? 3 : canBack ? 2 : 1;
  const chooseTest = (index?: number) => {
    setTestIndex(index);
    setTestDay(index === undefined ? day : savedTests[index].day);
    setResult(index === undefined ? "positive" : savedTests[index].result);
    setStage("test");
  };
  const atReport = Object.entries(onboarding.pregnancyReports ?? {}).sort(([a], [b]) => b.localeCompare(a));
  const displayEntries = stage === "home" || stage === "archived";
  const activeReport = !reportMode && stage === "home" && (!!savedReport && !savedReport.resolved || confirmed || postpartum);
  const centered = [g.tagRow, { justifyContent: "center" as const }];
  const insetDivider = { borderTopWidth: 1, borderColor: theme.colors.border, opacity: 0.55, marginHorizontal: 8 };
  const linkedPause = !reportMode && (stage === "archived"
    ? onboarding.trackingPauses?.find(pause => (pause.reportKey ?? pause.from) === key)
    : existing);
  const trackedDates = linkedPause ? [
    { label: "Last menstrual start", date: linkedPause.lastPeriod },
    { label: "Conception date", date: linkedPause.conception },
    { label: "Estimated delivery", date: linkedPause.dueDate },
    { label: "Birth date", date: linkedPause.birthDate },
    { label: "Pregnancy ended", date: linkedPause.status === "ended" && linkedPause.outcomeDateKnown ? linkedPause.through : undefined },
  ].filter(item => !!item.date) : [];
  const closedReports = atReport.filter(([, report]) => report.resolved);
  return <EditSheet onBack={canBack ? goBack : undefined} historyDepth={historyDepth}
    title={stage === "celebrate" ? "Congratulations" : stage === "history" ? "Pregnancy history" : reportMode ? "Missed period / Possible pregnancy" : "Pregnancy tracking"}
    titleSuffix={activeReport ? <Text style={{ fontStyle: "italic", color: theme.colors.text }}> — Active</Text> : undefined}
    headerAction={!reportMode && stage === "home" && savedReport && !savedReport.resolved &&
      <Pressable accessibilityRole="button" accessibilityLabel="Edit pregnancy tracking" accessibilityState={{ selected: editingReport }}
        disabled={busy} onPress={() => setEditingReport(true)} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
        <SymbolView name={{ ios: "pencil", android: "edit", web: "edit" }} size={26} tintColor={theme.colors.text} />
      </Pressable>}
    busy={busy} onClose={stage === "celebrate" ? () => setStage("details") : onClose}
    footer={stage === "home" && (reportMode || editingReport || lateDirty || removedTests.length > 0 || removedLateDays.length > 0) ? <View style={g.tagRow}>
      <ActionButton disabled={busy} onPress={onClose}>Cancel</ActionButton>
      <ActionButton disabled={busy} variant="primary" onPress={saveLate}>Save changes</ActionButton>
    </View> : undefined}>
    <View style={g.stack}>
      {endDialog && <DecisionDialog title="End this pregnancy report?"
        message="Save this report to history or delete it and its entries."
        confirmLabel="Save to history" onConfirm={() => endReport("archive")}
        alternativeLabel="Delete report" onAlternative={() => endReport("delete")} onCancel={() => setEndDialog(false)} />}
      {pendingEdit && <DecisionDialog title="How would you like to resume cycle tracking?"
        choices={[{ label: "Wait until I log my next cycle", onSelect: () => { setPendingEdit(null); pendingEdit(false); } },
          { label: "Resume from my last cycle", onSelect: () => { setPendingEdit(null); pendingEdit(true); } }]}
        onCancel={() => setPendingEdit(null)} />}
      {!!error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
      {stage === "history" && <View style={g.stack}>
        {!closedReports.length && <Text style={g.body}>No past pregnancies logged.</Text>}
        {closedReports.map(([id]) => <ActionButton key={id} onPress={() => { setSelectedReport(id); setStage("archived"); }}>
          {dateLabel(id)}
        </ActionButton>)}
      </View>}
      {displayEntries && <>
        {savedReport?.resolved && <Text style={g.label}>{savedReport.outcome === "archived" ? "Saved to history" : savedReport.outcome === "birth" ? "Baby was born" : savedReport.outcome === "ended" ? "Pregnancy ended" : savedReport.outcome === "cycleResumed" ? "Cycle tracking resumed" : "I’m not pregnant"}</Text>}
        {((!reportMode && visibleLateDays.length > 0) || visibleTests.length > 0 || trackedDates.length > 0) && (
          <View style={[g.card, { borderRadius: theme.radius.sm, gap: 6 }]}>
            {!reportMode && visibleLateDays.map((date, index) => <View key={date}>
              {index > 0 && <View style={insetDivider} />}
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8 }}>
                <Pressable disabled={!editingReport || !!savedReport?.resolved || busy} onPress={() => editLate(date)} style={{ flex: 1 }}>
                  <View style={centered}>
                    <Text style={[g.body, { fontStyle: "italic", fontSize: 18 }]}>Late period</Text>
                    <PregnancyStatusIcon name="late" color={theme.colors.text} />
                  </View>
                  <Text style={[g.body, { fontStyle: "italic", textAlign: "center" }]}>
                    Reported {dateLabel(date)}{savedReport && expectedForLateDay(savedReport, date) ? " · Expected " + dateLabel(expectedForLateDay(savedReport, date)!) : ""}
                  </Text>
                </Pressable>
                {editingReport && !savedReport?.resolved && <ModalCloseButton label={"Remove late period reported " + dateLabel(date)}
                  disabled={busy} onPress={() => {
                    setRemovedLateDays(previous => [...previous, date]);
                    if (lateDraft.original === date) {
                      setLateDraft({ selected: false, original: undefined, day: today, expected: "", pause: false });
                      setLateDirty(false);
                    }
                  }} />}
              </View>
            </View>)}
            {[...visibleTests].sort((a, b) => a.test.day.localeCompare(b.test.day) || a.index - b.index).map(({ test, index }, position) =>
              <View key={index}>
                {(position > 0 || !reportMode && visibleLateDays.length > 0) && <View style={insetDivider} />}
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 5 }}>
                  <PregnancyTestIcon size={32} />
                  <Pressable accessibilityRole="button" disabled={!editingReport || busy || savedReport?.resolved}
                    onPress={() => chooseTest(index)} style={{ flex: 1, minHeight: 42, justifyContent: "center" }}>
                    <Text style={g.label}>Pregnancy test</Text>
                    <Text style={g.body}>{dateLabel(test.day)} · {test.result === "unclear" ? "Unclear" : test.result === "positive" ? "Positive" : "Negative"}</Text>
                  </Pressable>
                  {editingReport && !savedReport?.resolved && <ModalCloseButton label="Remove pregnancy test" disabled={busy}
                    onPress={() => setRemovedTests(previous => [...previous, index])} />}
                </View>
              </View>)}
            {trackedDates.map(({ label, date }, index) => <View key={label}>
              {(index > 0 || visibleLateDays.length > 0 || visibleTests.length > 0) && <View style={insetDivider} />}
              <View style={{ paddingVertical: 8 }}>
                <Text style={g.label}>{label}</Text>
                <Text style={g.body}>{dateLabel(date!)}</Text>
              </View>
            </View>)}
          </View>
        )}
        {stage === "home" && !savedReport?.resolved && (reportMode || editingReport || !late) && (
          <View style={{ gap: 8 }}>
            <Pressable accessibilityRole="button" accessibilityState={{ selected: lateDraft.selected }}
              style={[g.outlineButton, { width: "100%", alignItems: "center" }, lateDraft.selected && g.filledSelection]}
              disabled={busy} onPress={toggleLate}>
              <View style={centered}>
                <Text style={g.tagText}>{lateDraft.selected ? "I’m late ✓" : "I’m late"}</Text>
                <PregnancyStatusIcon name="late" color={theme.colors.text} />
              </View>
            </Pressable>
            {lateDraft.selected && <>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                {!reportMode && <View style={{ flex: 1, minWidth: 155 }}>
                  {dateInput("Reported date", lateDraft.day, date => {
                    setLateDraft({ ...lateDraft, day: date, expected: lateDateLimits(data, onboarding, date).suggested });
                    setLateDirty(true);
                  }, { minDate: lateDraft.original && lateDraft.original < addDays(today, -90) ? lateDraft.original : addDays(today, -90) })}
                </View>}
                <View style={{ flex: 1, minWidth: 155 }}>
                  {dateInput("Missed expected period", lateDraft.expected || limits.suggested, date => {
                    setLateDraft({ ...lateDraft, expected: date }); setLateDirty(true);
                  }, { minDate: limits.min, maxDate: limits.max })}
                </View>
              </View>
              {!confirmed && !postpartum && <View style={centered}>
                {[false, true].map(pause => {
                  const selected = lateDraft.pause === pause;
                  const iconColor = selected ? theme.colors.primaryActionText : theme.colors.text;
                  return <ActionButton key={String(pause)} selected={selected}
                    trailing={pause || needsResume ? <PregnancyStatusIcon name={pause ? "pause" : "resume"} color={iconColor} /> : undefined}
                    variant={selected ? "primary" : "outline"} onPress={() => {
                      setLateDraft({ ...lateDraft, pause, expected: lateDraft.expected || limits.suggested }); setLateDirty(true);
                    }}>{pause ? "Pause tracking for now" : needsResume ? "Resume tracking" : "Keep tracking"}</ActionButton>;
                })}
              </View>}
            </>}
            <View style={insetDivider} />
          </View>
        )}
        {stage === "home" && !savedReport?.resolved && <ActionButton disabled={busy} onPress={() => chooseTest()}
          leading={<PregnancyTestIcon color={theme.colors.text} />}>Add test</ActionButton>}
        {reportMode && onOpenTracker && pregnancyTrackerVisible(onboarding, data) && button("View pregnancy tracker", onOpenTracker)}
        {stage === "home" && !reportMode && (confirmed || postpartum) && (!existing?.reportKey || existing.reportKey === key) &&
          button("Pregnancy details", () => { if (!lastPeriod) setLastPeriod(existing?.lastPeriod ?? ""); setStage("details"); }, true)}
        {stage === "home" && !reportMode && button("Hide", () => void run(() => ({ showPregnancyTracker: false })))}
        {savedReport && !savedReport.resolved && button("I’m not pregnant", resolveReport)}
        {savedReport?.resolved && !savedReport.outcome && button("Undo I’m not pregnant", () =>
          void run(s => reportPatch(s, previous => ({ ...previous, resolved: false })), "home"))}
        {!reportMode && savedReport && button("Remove this report", () => setEndDialog(true))}
        {!reportMode && stage === "home" && button("View history", () => setStage("history"))}
      </>}
      {stage === "test" && <>
        <View style={[g.card, { gap: 8, borderRadius: theme.radius.sm }]} >
        {dateInput("Test date", testDay, setTestDay)}
        <View style={g.tagRow}>
          {(["positive", "negative", "unclear"] as const).map(value => <ActionButton key={value}
            variant={result === value ? "primary" : "outline"} onPress={() => setResult(value)}>
            {value === "positive" ? "Positive" : value === "negative" ? "Negative" : "Unclear / invalid"}
          </ActionButton>)}
        </View>
        </View>
        {button(testIndex === undefined && !confirmed && !postpartum ? "Continue" : "Save test",
          () => testIndex === undefined && !confirmed && !postpartum ? setStage("result") : saveTest(), true)}
      </>}
      {stage === "result" && <>
        {result === "positive" && button("Yes, I’m pregnant", () => saveTest("pregnant"), true)}
        {button("I’m not sure · Pause tracking for now", () => saveTest("pause"))}
        {button("Save result · Keep tracking", () => saveTest())}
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
