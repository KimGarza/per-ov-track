import { PregnancyStatusIcon, PregnancyTestIcon } from "./PregnancyIcons";
import { ModalCloseButton } from "./ModalCloseButton";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { useAppTheme } from "./ThemeProvider";
import { useCycleData } from "./CycleDataProvider";
import { useToday } from "./useToday";
import { DecisionDialog } from "./DecisionDialog";
import { expectedForLateDay, finishPregnancyReport, lateDateLimits, reportOwnsPossiblePause } from "@/utils/pregnancyReportEdits";
import { applyPregnancyEdit, type PregnancyEdit } from "@/utils/pregnancyEdits";
import { EditSheet } from "./EditSheet";
import { ActionButton } from "./ActionButton";
import { DatePickerField } from "./DatePickerDialog";
import { Text } from "./Themed";
import { addDays, daysBetween, parseDate } from "@/utils/cycle";
import { cycleSchedule } from "@/utils/cycleModel";
import { effectiveTrackingSettings, pregnancyTrackerVisible } from "@/utils/cycleAnchors";
import { pregnancyReportKey, reportLateDays, pregnancyTestTypes, type CycleOnboarding, type PregnancyReport, type PregnancyTest, type TrackingPause } from "@/utils/onboarding";
import verses from "@/data/pregnancy-verses.json";

export { PregnancyIcon } from "./PregnancyIcons";

type Stage = "home" | "details" | "outcome" | "history" | "archived";
type TestDraft = {
  index?: number;
  day: string;
  result?: PregnancyTest["result"];
  type?: PregnancyTest["type"];
  fromPregnancy: boolean;
};
const active = (s: CycleOnboarding) => s.trackingPauses?.find(p => !p.through);
const replaceActive = (s: CycleOnboarding, next: TrackingPause) => [...(s.trackingPauses ?? []).filter(p => !!p.through && p.from !== next.from), next].sort((a,b) => a.from.localeCompare(b.from));
const testResultLabels = { positive: "Positive", negative: "Negative", unclear: "Unclear / invalid" } as const;
const dateLabel = (d: string) => parseDate(d).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

export function PregnancyMenu({ day, onClose, reportMode = false, preview, onApply, showDetails = false }: {
  day: string; onClose: () => void; reportMode?: boolean; preview?: CycleOnboarding; showDetails?: boolean;
  onApply?: (edit: PregnancyEdit) => void;
}) {
  const { data, onboarding: persistedSettings, changeTrackingSettings } = useCycleData();
  const onboarding = preview ?? persistedSettings;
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
  const [stagedTests, setStagedTests] = useState<PregnancyTest[]>();
  const allTests = stagedTests ?? savedTests;
  const visibleTests = allTests.map((test, position) => ({ test, position }))
    .filter(({ test }) => !reportMode || test.day === day);
  const legacyPostpartum = !existing && !onboarding.trackingPauses?.length && (onboarding.postpartum || onboarding.breastfeeding);
  const legacyPregnant = !existing && !onboarding.trackingPauses?.length && (onboarding.pregnant || onboarding.pregnancyIntent === "pregnant");
  const confirmed = existing?.status === "pregnant" || legacyPregnant;
  const postpartum = existing?.status === "postpartum" || legacyPostpartum;
  const [stage, setStage] = useState<Stage>(showDetails ? "details" : "home");
  const [justConfirmed, setJustConfirmed] = useState(showDetails);
  const [editingReport, setEditingReport] = useState(reportMode);
  const [endDialog, setEndDialog] = useState(false);
  const [pendingEdit, setPendingEdit] = useState<((lastCycle: boolean) => void) | null>(null);
  const [testDraft, setTestDraft] = useState<TestDraft>();
  const [pregnancyTestRecorded, setPregnancyTestRecorded] = useState(false);
  const [status, setStatus] = useState<PregnancyEdit["status"]>();
  const [resumeLastCycle, setResumeLastCycle] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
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
    setEditingReport(true);
    if (!lateDraft.selected) { editLate(lateDraft.original); return; }
    setLateDraft({ selected: false, original: lateDraft.original, day: reportMode ? day : today, expected: "", pause: false });
    setLateDirty(true);
  };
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
  const needsResume = reportOwnsPossiblePause(onboarding, key);
  const saveChanges = () => {
    if (testDraft) return;
    if (!lateDirty && !stagedTests && !removedLateDays.length && !status) { onClose(); return; }
    const expected = lateDraft.expected || limits.suggested;
    if (lateDirty && lateDraft.selected && (!valid(lateDraft.day) ||
        lateDraft.day < addDays(today, -90) && lateDraft.day !== lateDraft.original ||
        !valid(expected) || expected < limits.min || expected > limits.max)) {
      setError("Choose an expected period date within the allowed range.");
      return;
    }
    const edit: PregnancyEdit = {
      key, today,
      late: lateDirty ? { original: lateDraft.original, day: lateDraft.selected ? lateDraft.day : undefined, expected } : undefined,
      removedLateDays,
      tests: stagedTests ? { before: savedTests, after: stagedTests } : undefined,
      tracking: lateDirty && lateDraft.selected && !confirmed && !postpartum ? lateDraft.pause ? "pause" : "keep" : undefined,
      status, resumeLastCycle, lastPeriod: retainedPeriod,
    };
    const change = (settings: CycleOnboarding) => applyPregnancyEdit(settings, edit);
    const openDetails = status === "pregnant" && !confirmed;
    if (onApply) { onApply(edit); return; }
    if (openDetails) {
      setJustConfirmed(true);
      if (!lastPeriod) setLastPeriod(retainedPeriod ?? "");
    }
    void run(change, openDetails ? "details" : undefined);
  };
  const endReport = (action: "archive" | "delete") => {
    setEndDialog(false);
    const persist = (lastCycle: boolean) => void run(s => finishPregnancyReport(s, key, action, today, lastCycle));
    if (needsResume) setPendingEdit(() => persist);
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
  const goBack = () => {
    setError("");
    if (showDetails && stage === "details") { onClose(); return; }
    if (stage === "archived") setSelectedReport(undefined);
    setStage(stage === "outcome" ? "details" : stage === "archived" ? "history" : "home");
  };
  const canBack = stage !== "home";
  const historyDepth = stage === "archived" ? 3 : canBack && !showDetails ? 2 : 1;
  const chooseTest = (index?: number, fromPregnancy = false) => {
    const existingTest = index === undefined ? undefined : allTests[index];
    setTestDraft({ index, day: existingTest?.day ?? day, result: existingTest?.result,
      type: existingTest?.type, fromPregnancy });
  };
  const saveTest = () => {
    if (!testDraft?.result || !valid(testDraft.day) || !testDraft.day) return;
    const { index, day: testDay, result, type } = testDraft;
    const test = { day: testDay, result, ...(type ? { type } : {}) };
    setStagedTests(index === undefined ? [...allTests, test] : allTests.map((entry, i) => i === index ? test : entry));
    if (testDraft.fromPregnancy || status === "pregnant" && result === "positive") setPregnancyTestRecorded(true);
    setTestDraft(undefined);
  };
  const atReport = Object.entries(onboarding.pregnancyReports ?? {}).sort(([a], [b]) => b.localeCompare(a));
  const displayEntries = stage === "home" || stage === "archived";
  const activeReport = !reportMode && stage === "home" && (!!savedReport && !savedReport.resolved || confirmed || postpartum);
  const centered = [g.tagRow, { justifyContent: "center" as const }];
  const insetDivider = { borderTopWidth: 1, borderColor: theme.colors.border, opacity: 0.55, marginHorizontal: 8 };
  const option = (label: string, selected: boolean, onPress: () => void, disabled = false) =>
    <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected, disabled: busy || disabled }}
      disabled={busy || disabled} onPress={onPress} style={[{ paddingHorizontal: 8, paddingVertical: 12 },
        selected && { borderBottomWidth: 2, borderBottomColor: theme.colors.rose }]}>
      <Text style={[g.body, { color: selected ? theme.colors.rose : theme.colors.text }]}>{label}{selected ? " ✓" : ""}</Text>
    </Pressable>;
  const testForm = testDraft && <View style={[g.stack, testDraft.fromPregnancy && { backgroundColor: theme.colors.roseWash,
      borderRadius: theme.radius.sm, padding: theme.spacing.sm }]}>
    {dateInput("Test date", testDraft.day, date => setTestDraft({ ...testDraft, day: date }))}
    <View style={centered}>
      {(Object.keys(testResultLabels) as PregnancyTest["result"][]).map(result =>
        option(testResultLabels[result], testDraft.result === result, () => setTestDraft({ ...testDraft, result })))}
    </View>
    <View style={centered}>
      {(Object.keys(pregnancyTestTypes) as (keyof typeof pregnancyTestTypes)[]).map(type =>
        option(pregnancyTestTypes[type], testDraft.type === type, () => setTestDraft({ ...testDraft, type })))}
    </View>
    {testDraft.result === "positive" && !confirmed && option("Yes, I’m pregnant", status === "pregnant", () => setStatus("pregnant"))}
    <View style={[g.tagRow, { justifyContent: "flex-end" }]}>
      <ActionButton disabled={busy} onPress={() => setTestDraft(undefined)}>Cancel test</ActionButton>
      <ActionButton variant="primary" disabled={busy || !testDraft.result || !testDraft.type || !testDraft.day || !valid(testDraft.day)}
        onPress={saveTest}>Save test</ActionButton>
    </View>
  </View>;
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
  const verse = verses[Math.abs(daysBetween("2000-01-01", day)) % verses.length];
  return <EditSheet onBack={canBack ? goBack : undefined} historyDepth={historyDepth}
    title={stage === "history" ? "Pregnancy history" : reportMode ? "Missed period / Possible pregnancy" : "Pregnancy tracking"}
    titleSuffix={activeReport ? <Text style={{ fontStyle: "italic", color: theme.colors.text }}> — Active</Text> : undefined}
    headerAction={!reportMode && stage === "home" && savedReport && !savedReport.resolved &&
      <Pressable accessibilityRole="button" accessibilityLabel="Edit pregnancy tracking" accessibilityState={{ selected: editingReport }}
        disabled={busy} onPress={() => setEditingReport(true)} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
        <SymbolView name={{ ios: "pencil", android: "edit", web: "edit" }} size={26} tintColor={theme.colors.text} />
      </Pressable>}
    busy={busy} onClose={onClose}
    footer={stage === "home" && (reportMode || editingReport || lateDirty || !!stagedTests || removedLateDays.length > 0) ? <View style={[g.tagRow, { justifyContent: "flex-end" }]}>
      <ActionButton disabled={busy} onPress={onClose}>Cancel</ActionButton>
      <ActionButton disabled={busy || !!testDraft} variant="primary" onPress={saveChanges}>Save changes</ActionButton>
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
        {(!editingReport && ((!reportMode && visibleLateDays.length > 0) || visibleTests.length > 0 || trackedDates.length > 0)) && (
          <View style={[g.card, { borderRadius: theme.radius.sm, gap: 6 }]}>
            {!reportMode && visibleLateDays.map((date, index) => <View key={date}>
              {index > 0 && <View style={insetDivider} />}
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 8 }}>
                <View style={{ flex: 1 }}>
                  <View style={centered}>
                    <Text style={[g.body, { fontStyle: "italic", fontSize: 18 }]}>Late period</Text>
                  </View>
                  <Text style={[g.body, { fontStyle: "italic", textAlign: "center" }]}>
                    Reported {dateLabel(date)}{savedReport && expectedForLateDay(savedReport, date) ? " · Expected " + dateLabel(expectedForLateDay(savedReport, date)!) : ""}
                  </Text>
                </View>
              </View>
            </View>)}
            {[...visibleTests].sort((a, b) => a.test.day.localeCompare(b.test.day) || a.position - b.position).map(({ test, position: testPosition }, position) =>
              <View key={testPosition}>
                {(position > 0 || !reportMode && visibleLateDays.length > 0) && <View style={insetDivider} />}
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 5 }}>
                  <PregnancyTestIcon size={32} />
                  <View style={{ flex: 1, minHeight: 42, justifyContent: "center" }}>
                    <Text style={g.label}>Pregnancy test</Text>
                    <Text style={g.body}>{dateLabel(test.day)} · {testResultLabels[test.result]}{test.type ? ` · ${pregnancyTestTypes[test.type]}` : ""}</Text>
                  </View>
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
                <Text style={[g.body, { fontSize: 17 }]}>I’m late</Text>
                {lateDraft.selected && <Text style={[g.body, { fontSize: 24 }]}>✓</Text>}
              </View>
            </Pressable>
            {!reportMode && editingReport && visibleLateDays.filter(date => date !== lateDraft.original).map(date =>
              <View key={date} style={centered}>
                {option(dateLabel(date), false, () => editLate(date), lateDirty)}
                <ModalCloseButton label={`Remove late period reported ${dateLabel(date)}`} disabled={busy}
                  onPress={() => setRemovedLateDays(previous => [...previous, date])} />
              </View>)}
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
                <Text style={g.body}>Prediction Tracking</Text>
                {[true, false].map(pause => {
                  const selected = lateDraft.pause === pause;
                  return <Pressable key={String(pause)} accessibilityRole="button" accessibilityLabel={pause ? "Pause predictions" : "Resume predictions"}
                    accessibilityState={{ selected }} disabled={busy}
                    style={[g.outlineButton, { minWidth: 44, minHeight: 44, alignItems: "center", justifyContent: "center" }, selected && g.filledSelection]}
                    onPress={() => { setLateDraft({ ...lateDraft, pause, expected: lateDraft.expected || limits.suggested }); setLateDirty(true); }}>
                    <PregnancyStatusIcon name={pause ? "pause" : "resume"} color={theme.colors.text} />
                  </Pressable>;
                })}
              </View>}
            </>}
            <View style={insetDivider} />
          </View>
        )}
        {stage === "home" && status !== "notPregnant" && needsResume && lateDirty && !lateDraft.pause && <View style={centered}>
          {option("Wait until I log my next cycle", !resumeLastCycle, () => setResumeLastCycle(false))}
          {option("Resume from my last cycle", resumeLastCycle, () => setResumeLastCycle(true))}
        </View>}
        {stage === "home" && !savedReport?.resolved && <>
          <View style={g.tagRow}>
            <PregnancyTestIcon color={theme.colors.text} />
            <Text style={g.body}>Tests</Text>
            <Text style={[g.caption, { fontStyle: "italic" }]}>— {visibleTests.length ? `${visibleTests.length} ${visibleTests.length === 1 ? "test" : "tests"} recorded` : "No tests recorded"}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy || !!testDraft }} disabled={busy || !!testDraft}
            onPress={() => { setEditingReport(true); chooseTest(); }} style={[g.tagRow, { alignSelf: "flex-start", opacity: testDraft ? 0.5 : 1 }]}>
            <View style={{ borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.text, borderRadius: 12,
              width: 22, height: 22, alignItems: "center", justifyContent: "center" }}><Text style={g.body}>+</Text></View>
            <Text style={g.body}>Add Test</Text>
          </Pressable>
          {editingReport && visibleTests.map(({ test, position }) => testDraft?.index !== position &&
            <View key={position} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <PregnancyTestIcon size={28} />
              <Pressable disabled={busy || !!testDraft} onPress={() => chooseTest(position)} style={{ flex: 1 }}>
                <Text style={g.body}>{dateLabel(test.day)} · {testResultLabels[test.result]}{test.type ? ` · ${pregnancyTestTypes[test.type]}` : ""}</Text>
              </Pressable>
              <ModalCloseButton label="Remove pregnancy test" disabled={busy || !!testDraft}
                onPress={() => setStagedTests(allTests.filter((_, i) => i !== position))} />
            </View>)}
          {testDraft && !testDraft.fromPregnancy && testForm}
          <View style={insetDivider} />
          <View style={centered}>
            {(["pregnant", "notPregnant"] as const).map(choice => option(
              choice === "pregnant" ? "I’m pregnant" : "I’m not pregnant",
              (status ?? (confirmed ? "pregnant" : undefined)) === choice,
              () => { setEditingReport(true); setStatus(choice); if (testDraft?.fromPregnancy && choice !== "pregnant") setTestDraft(undefined); },
            ))}
          </View>
          {status === "notPregnant" && <View style={centered}>
            {option("Wait until I log my next cycle", !resumeLastCycle, () => setResumeLastCycle(false))}
            {option("Resume from my last cycle", resumeLastCycle, () => setResumeLastCycle(true))}
          </View>}
          {status === "pregnant" && !confirmed && <>
            <View style={centered}>{option("Test taken?", !!testDraft?.fromPregnancy || pregnancyTestRecorded, () => chooseTest(undefined, true), !!testDraft)}</View>
            {testDraft?.fromPregnancy && testForm}
          </>}
        </>}
        {stage === "home" && !reportMode && (confirmed || postpartum) && (!existing?.reportKey || existing.reportKey === key) &&
          button("Pregnancy details", () => { if (!lastPeriod) setLastPeriod(existing?.lastPeriod ?? ""); setStage("details"); }, true)}
        {stage === "home" && !reportMode && button("Hide", () => void run(() => ({ showPregnancyTracker: false })))}
        {savedReport?.resolved && !savedReport.outcome && button("Undo I’m not pregnant", () =>
          void run(s => reportPatch(s, previous => ({ ...previous, resolved: false })), "home"))}
        {!reportMode && savedReport && button("Remove this report", () => setEndDialog(true))}
        {!reportMode && stage === "home" && button("View history", () => setStage("history"))}
      </>}
      {stage === "details" && <>
        {justConfirmed && <View style={g.card}>
          <Text style={g.body}>Wishing you peace and joy on this journey.</Text>
          <Text style={g.body}>{verse.text}</Text>
          <Text style={g.scriptureReference}>{verse.reference} · KJV</Text>
        </View>}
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
