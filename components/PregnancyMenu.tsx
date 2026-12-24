import { PregnancyIcon, PregnancyStatusIcon, PregnancyTestIcon } from "./PregnancyIcons";
import { Dropdown } from "./Dropdown";
import { ModalCloseButton } from "./ModalCloseButton";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { useAppTheme } from "./ThemeProvider";
import { useCycleData } from "./CycleDataProvider";
import { useToday } from "./useToday";
import { DecisionDialog } from "./DecisionDialog";
import { expectedForLateDay, finishPregnancyReport, lateDateLimits, reportOwnsPossiblePause } from "@/utils/pregnancyReportEdits";
import { applyPregnancyEdit, canReopenPregnancy, pregnancyStatusForDay, pregnancyStatusEvents, type PregnancyEdit } from "@/utils/pregnancyEdits";
import { EditSheet } from "./EditSheet";
import { ActionButton } from "./ActionButton";
import { DatePickerField } from "./DatePickerDialog";
import { Text } from "./Themed";
import { addDays, daysBetween, parseDate } from "@/utils/cycle";
import { cycleSchedule } from "@/utils/cycleModel";
import { effectiveTrackingSettings, pregnancyTrackerVisible } from "@/utils/cycleAnchors";
import { pregnancyReportKey, reportLateDays, pregnancyTestTypes, pregnancyStatusLabels, type PregnancyStatusEvent, type CycleOnboarding, type PregnancyReport, type PregnancyTest, type TrackingPause } from "@/utils/onboarding";
import verses from "@/data/pregnancy-verses.json";

export { PregnancyIcon } from "./PregnancyIcons";

type Stage = "home" | "details" | "outcome" | "history" | "archived";
type TestDraft = {
  index?: number;
  day: string;
  result?: PregnancyTest["result"];
  type?: PregnancyTest["type"];
};
const active = (s: CycleOnboarding) => s.trackingPauses?.find(p => !p.through);
const replaceActive = (s: CycleOnboarding, next: TrackingPause) => [...(s.trackingPauses ?? []).filter(p => !!p.through && p.from !== next.from), next].sort((a,b) => a.from.localeCompare(b.from));
const testResultLabels = { positive: "Positive", negative: "Negative", unclear: "Unclear / invalid" } as const;
const dateLabel = (d: string) => parseDate(d).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

export function PregnancyMenu({ day, onClose, reportMode = false, preview, onApply, onOpenTracker, showDetails = false }: {
  day: string; onClose: () => void; reportMode?: boolean; preview?: CycleOnboarding; showDetails?: boolean;
  onApply?: (edit: PregnancyEdit) => void;
  onOpenTracker?: () => void;
}) {
  const { data, onboarding: persistedSettings, changeTrackingSettings } = useCycleData();
  const onboarding = preview ?? persistedSettings;
  const { styles: g, theme } = useAppTheme();
  const today = useToday(), effective = effectiveTrackingSettings(data, onboarding, today), existing = active(effective);
  const [selectedReport, setSelectedReport] = useState<string>();
  const openKey = existing?.reportKey ?? Object.keys(onboarding.pregnancyReports ?? {}).sort().reverse()
    .find(id => !onboarding.pregnancyReports?.[id].resolved);
  const key = selectedReport ?? (reportMode ? pregnancyReportKey(onboarding, day) : undefined) ?? openKey ?? day;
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
  const [lateExpanded, setLateExpanded] = useState(false);
  const [statusExpanded, setStatusExpanded] = useState(false);
  const [expandedDetails, setExpandedDetails] = useState<number>();
  const [editingDetails, setEditingDetails] = useState(false);
  const [stagedDetails, setStagedDetails] = useState<PregnancyEdit["details"]>();
  const [estimateSelected, setEstimateSelected] = useState(false);
  const [estimateDay, setEstimateDay] = useState("");
  const [editingReport, setEditingReport] = useState(reportMode);
  const [endDialog, setEndDialog] = useState(false);
  const [pendingEdit, setPendingEdit] = useState<((lastCycle: boolean) => void) | null>(null);
  const [testDraft, setTestDraft] = useState<TestDraft>();
  const [reopen, setReopen] = useState(false);
  const [reopenDialog, setReopenDialog] = useState<(() => void) | null>(null);
  const [blockedReopen, setBlockedReopen] = useState(false);
  const [deleteHistory, setDeleteHistory] = useState(false);
  const [statusEventsDraft, setStatusEventsDraft] = useState<PregnancyStatusEvent[]>();
  const [selectedStatus, setSelectedStatus] = useState<number>();
  const [statusDay, setStatusDay] = useState(day);
  const [testError, setTestError] = useState(false);
  const closed = !!savedReport?.resolved && !reopen;
  const savedEvents = pregnancyStatusEvents(onboarding, key);
  const statusEvents = statusEventsDraft ?? savedEvents;
  const currentStatus = pregnancyStatusForDay(onboarding, reportMode ? day : today, key);
  const statusHeading = currentStatus && { pregnant: "Pregnant", unsure: "Uncertain", notPregnant: "Not pregnant",
    ended: "Pregnancy loss", birth: "Birth recorded" }[currentStatus.event.status];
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
  const discovery = [...savedEvents].reverse().find(event => event.status === "pregnant")?.day ?? existing?.confirmedOn ?? day;
  const [discoveryDay, setDiscoveryDay] = useState(discovery);
  const unknownOutcome = !outcomeDay;
  const [lateDraft, setLateDraft] = useState(() => ({
    selected: late, original: reportMode ? (late ? day : undefined) : lateDays.at(-1),
    day: reportMode ? day : lateDays.at(-1) ?? today,
    expected: late && savedReport ? expectedForLateDay(savedReport, reportMode ? day : lateDays.at(-1)!) ?? "" : "",
    pause: reportOwnsPossiblePause(onboarding, key) || savedReport?.decision === "pause",
  }));
  const inferStart = (expected: string) => {
    const event = cycleSchedule(data, { ...onboarding, trackingPauses: [], pregnant: false, pregnancyIntent: "unsure" }, today)
      .events.filter(event => event.kind === "menstrual" && event.day < expected).at(-1);
    return event ? { day: event.day, estimated: !event.recorded || undefined } : undefined;
  };
  const [lateStart, setLateStart] = useState(() => {
    const reported = reportMode ? day : lateDays.at(-1);
    return reported && savedReport ? savedReport.lastMenstrualStartsByDay?.[reported] ??
      (!savedReport.lastMenstrualStartsByDay ? inferStart(expectedForLateDay(savedReport, reported) ?? reported) : undefined) : undefined;
  });
  const [lateDirty, setLateDirty] = useState(false);
  const limits = lateDateLimits(data, onboarding, lateDraft.day);
  const editLate = (original?: string) => {
    const reported = reportMode ? day : original ?? today;
    const defaults = lateDateLimits(data, onboarding, reported);
    setLateDraft({ selected: true, original, day: reported,
      expected: (original && savedReport && expectedForLateDay(savedReport, original)) || defaults.suggested,
      pause: reportOwnsPossiblePause(onboarding, key) || savedReport?.decision === "pause" });
    setLateStart(original && savedReport ? savedReport.lastMenstrualStartsByDay?.[original] : inferStart(defaults.suggested));
    setLateDirty(true);
  };
  const toggleLate = () => {
    setEditingReport(true);
    setLateExpanded(true);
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
    const openTest = testDraft ? collectTest() : undefined;
    if (testDraft && !openTest) return;
    if (status && status !== "pregnant" && !savedReport && !lateDraft.selected && !(openTest ?? allTests).length) {
      setError("Add a late period or test before choosing this status.");
      return;
    }
    if (status && (!statusDay || !valid(statusDay))) {
      setError("Choose a pregnancy status date through today.");
      return;
    }
    const editedEvents = editStatusEvents();
    if (!lateDirty && !stagedTests && !openTest && !removedLateDays.length && !status && !statusEventsDraft && !reopen && !stagedDetails) { onClose(); return; }
    const expected = lateDraft.expected || limits.suggested;
    if (lateDirty && lateDraft.selected && (!valid(lateDraft.day) ||
        lateDraft.day < addDays(today, -90) && lateDraft.day !== lateDraft.original ||
        !valid(expected) || expected < limits.min || expected > limits.max || !!lateStart && (!valid(lateStart.day) || lateStart.day >= expected))) {
      setError("Choose an expected period date within the allowed range.");
      return;
    }
    const edit: PregnancyEdit = {
      key, today,
      late: lateDirty ? { original: lateDraft.original, day: lateDraft.selected ? lateDraft.day : undefined, expected, lastStart: lateStart } : undefined,
      removedLateDays,
      tests: openTest || stagedTests ? { before: savedTests, after: openTest ?? stagedTests! } : undefined,
      tracking: lateDirty && lateDraft.selected && !confirmed && !postpartum ? lateDraft.pause ? "pause" : "keep" : undefined,
      status: selectedStatus === undefined ? status : undefined,
      statusDay, reopen, statusChanges: editedEvents ? { before: savedEvents, after: editedEvents } : undefined,
      resumeLastCycle, lastPeriod: lateStart?.day ?? retainedPeriod, details: stagedDetails,
    };
    const change = (settings: CycleOnboarding) => applyPregnancyEdit(settings, edit);
    const openDetails = status === "pregnant" && !confirmed &&
      (selectedStatus === undefined || statusEvents[selectedStatus]?.status !== "pregnant");
    if (onApply) { onApply(edit); return; }
    if (openDetails) {
      setJustConfirmed(true);
      setDiscoveryDay(statusDay);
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
  const saveDetails = (inline = false) => {
    if (!discoveryDay || !valid(discoveryDay) || ![conception, lastPeriod].every(v => valid(v)) || !valid(dueDate, true) || (dueDate && conception && dueDate < conception) || (conception && lastPeriod && conception < lastPeriod) || (dueDate && lastPeriod && dueDate < lastPeriod)) {
      setError("Please check the dates. Leave any unknown date blank."); return;
    }
    const details = { eventIndex: inline ? expandedDetails : undefined, discoveryDay, lastPeriod: lastPeriod || undefined,
      conception: conception || undefined, dueDate: dueDate || undefined };
    if (inline) {
      setStagedDetails(details);
      setEditingDetails(false);
      return;
    }
    if (onApply) { onApply({ key, today, details, removedLateDays: [], resumeLastCycle }); return; }
    void run((settings, current) => {
      const old = active(current) ?? { from: today, status: legacyPostpartum ? "postpartum" as const : "pregnant" as const };
      const events = [...pregnancyStatusEvents(settings, key)];
      const index = events.map((event, position) => ({ event, position })).filter(({ event }) => event.status === "pregnant")
        .sort((a, b) => a.event.day.localeCompare(b.event.day)).at(-1)?.position;
      if (index !== undefined) events[index] = { ...events[index], day: discoveryDay, details: { lastPeriod: details.lastPeriod, conception: details.conception, dueDate: details.dueDate } };
      return {
        ...(index !== undefined ? reportPatch(settings, report => ({ ...report, statusEvents: events })) : {}),
        trackingPauses: replaceActive(current, { ...old, conception: conception || undefined, dueDate: dueDate || undefined, lastPeriod: lastPeriod || undefined }),
        pregnant: old.status === "pregnant",
      };
    });
  };
  const finish = (estimate: boolean) => {
    if (estimate && (!estimateDay || !valid(estimateDay, true) || estimateDay <= today)) {
      setError("Choose a tentative prediction date after today.");
      return;
    }
    if (!unknownOutcome && (!outcomeDay || !valid(outcomeDay) || (existing && outcomeDay < existing.from))) { setError("Choose a date during this pregnancy, on or before today."); return; }
    void run((s, current) => {
      const old = active(current) ?? { from: legacyPregnant && outcomeDay && outcomeDay < today ? outcomeDay : today, status: "pregnant" as const };
      const date = unknownOutcome ? today : outcomeDay;
      const pause: TrackingPause = { ...old, status: outcome, outcomeRecordedOn: today, confirmedOn: old.confirmedOn && old.confirmedOn <= date ? old.confirmedOn : undefined, outcomeDateKnown: !unknownOutcome,
        ...(outcome === "ended" ? { through: date, returnEstimate: estimate, returnEstimateDay: estimate ? estimateDay : undefined, waitForAnchor: true } : { through: undefined, birthDate: unknownOutcome ? undefined : date, waitForAnchor: true }) };
      return { showPregnancyTracker: pregnancyTrackerVisible(s, data), ...(s.pregnancyReports?.[key]
        ? reportPatch(s, previous => ({ ...previous, statusEvents: [...pregnancyStatusEvents(s, key), { day: date, status: outcome === "postpartum" ? "birth" : "ended" }], resolved: true, outcome: outcome === "postpartum" ? "birth" : "ended", decision: "pregnant" })) : {}),
        trackingPauses: replaceActive(current, pause), pregnant: false, postpartum: outcome === "postpartum",
        pregnancyIntent: s.pregnancyIntent === "pregnant" ? "unsure" : s.pregnancyIntent };
    });
  };
  const dateInput = (label: string, value: string, setter: (v: string) => void, options: {
    optional?: boolean; minDate?: string; maxDate?: string; future?: boolean; hideLabel?: boolean;
  } = {}) => <DatePickerField label={label} value={value} initialDate={day > today ? today : day} disabled={busy}
    minDate={options.minDate} maxDate={options.maxDate ?? (options.future ? undefined : today)} optional={options.optional} hideLabel={options.hideLabel}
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
  const chooseTest = (index?: number) => {
    setTestError(false);
    const existingTest = index === undefined ? undefined : allTests[index];
    setTestDraft({ index, day: existingTest?.day ?? day, result: existingTest?.result,
      type: existingTest?.type ?? "digital" });
  };
  const collectTest = () => {
    if (!testDraft?.result || !testDraft.type || !valid(testDraft.day) || !testDraft.day) {
      setTestError(true);
      return undefined;
    }
    const { index, day: testDay, result, type } = testDraft;
    const test = { day: testDay, result, type };
    return index === undefined ? [...allTests, test] : allTests.map((entry, i) => i === index ? test : entry);
  };
  const closeTest = () => { setTestDraft(undefined); setTestError(false); };
  const saveTest = () => {
    const tests = collectTest();
    if (!tests) return;
    setStagedTests(tests);
    closeTest();
  };
  const reopenFor = (action: () => void) => {
    if (!closed) { action(); return; }
    if (!canReopenPregnancy(onboarding, key)) { setBlockedReopen(true); return; }
    setReopenDialog(() => action);
  };
  const editStatusEvents = () => selectedStatus !== undefined && status
    ? statusEvents.map((event, index) => index === selectedStatus ? { day: statusDay, status, ...(status === "pregnant" && event.details ? { details: event.details } : {}) } : event)
    : statusEventsDraft;
  const selectEvent = (event: PregnancyStatusEvent, index: number) => reopenFor(() => {
    setStatusExpanded(true);
    setSelectedStatus(index);
    setStatusDay(event.day);
    setStatus(event.status === "ended" || event.status === "birth" ? undefined : event.status);
  });
  const removeEvent = (index: number) => reopenFor(() => {
    setStatusEventsDraft(statusEvents.filter((_, i) => i !== index));
    setSelectedStatus(undefined);
    setStatus(undefined);
  });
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
  const choiceButton = (label: string, selected: boolean, onPress: () => void) =>
    <ActionButton key={label} selected={selected} disabled={busy}
      style={selected ? { backgroundColor: theme.colors.roseWash, borderColor: theme.colors.primaryAction, borderWidth: 2 } : undefined}
      onPress={onPress}>{label}{selected ? " ✓" : ""}</ActionButton>;
  const trash = (label: string, onPress: () => void, disabled = false) =>
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy || disabled} onPress={onPress}
      style={{ width: 44, height: 44, justifyContent: "center", alignItems: "center", opacity: disabled ? 0.5 : 1 }}>
      <SymbolView name={{ ios: "trash", android: "delete_outline", web: "delete_outline" }} size={20} tintColor={theme.colors.text} />
    </Pressable>;
  const testForm = testDraft && <View style={[g.card, g.stack]}>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      <View style={{ flex: 1, minWidth: 130 }}>
        {dateInput("Test date", testDraft.day, date => setTestDraft({ ...testDraft, day: date }))}
      </View>
      <View style={{ flex: 1, minWidth: 130, gap: theme.spacing.xs }}>
        <Text style={g.label}>Test type</Text>
        <Dropdown label="Test type" value={testDraft.type ?? "digital"} disabled={busy} compact
          options={(Object.keys(pregnancyTestTypes) as (keyof typeof pregnancyTestTypes)[]).map(value => ({ value, label: pregnancyTestTypes[value] }))}
          onChange={type => setTestDraft({ ...testDraft, type })} />
      </View>
    </View>
    <View style={insetDivider} />
    <Text style={g.label}>Test results</Text>
    <View accessibilityRole="radiogroup" accessibilityLabel="Test results"
      style={[g.tagRow, { justifyContent: "space-between" }]}>
      {(["negative", "positive", "unclear"] as const).map(result => {
        const selected = testDraft.result === result;
        const accent = selected ? theme.colors.primaryAction : theme.colors.text;
        return <Pressable key={result} accessibilityRole="radio" accessibilityState={{ checked: selected, disabled: busy }}
          disabled={busy} onPress={() => setTestDraft({ ...testDraft, result })}
          style={{ flexDirection: "row", gap: 6, alignItems: "center", minHeight: 44 }}>
          <View style={{ borderWidth: 1.5, borderColor: accent, width: 16, height: 16, borderRadius: 8,
            alignItems: "center", justifyContent: "center" }}>
            {selected && <View style={{ backgroundColor: accent, width: 10, height: 10, borderRadius: 5 }} />}
          </View>
          <Text style={g.body}>{testResultLabels[result]}</Text>
          <View accessible={false} style={{ flexDirection: "row", justifyContent: "center", gap: 5,
            borderWidth: 1, borderColor: theme.colors.text, borderRadius: 8, width: 35, height: 14 }}>
            {(result === "negative" ? [0] : [0, 1]).map(line =>
              <View key={line} style={{ width: 2, backgroundColor: "#D34C75", opacity: result === "unclear" ? 0.35 : 1 }} />)}
          </View>
        </Pressable>;
      })}
    </View>
    <View style={insetDivider} />
    {testError && <Text accessibilityRole="alert" style={g.errorText}>
      {!valid(testDraft.day) || !testDraft.day ? "Choose a test date through today." : "Select a test result to save this test."}
    </Text>}
    <View style={[g.tagRow, { justifyContent: "flex-end" }]}>
      <ActionButton disabled={busy} onPress={closeTest}>Cancel</ActionButton>
      <ActionButton variant="primary" disabled={busy} onPress={saveTest}>Save changes</ActionButton>
    </View>
  </View>;
  const linkedPause = stage === "archived" || closed
    ? onboarding.trackingPauses?.filter(pause => (pause.reportKey ?? pause.from) === key).at(-1)
    : existing;
  const dateRow = (label: string, value: string, setter: (date: string) => void, opts: { optional?: boolean; future?: boolean } = {}) =>
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Text style={[g.body, { flex: 1 }]}>{label}</Text>
      <View style={{ flex: 1 }}>{dateInput(label, value, setter, { ...opts, hideLabel: true })}</View>
    </View>;
  const detailsFields = <>
    {dateRow("Discovery date", discoveryDay, setDiscoveryDay)}
    {dateRow("Last menstrual start", lastPeriod, setLastPeriod, { optional: true })}
    {dateRow("Conception date", conception, setConception, { optional: true })}
    {dateRow("Estimated delivery date", dueDate, setDueDate, { optional: true, future: true })}
  </>;
  const detailsFor = (index: number) => {
    const event = statusEvents[index];
    const latest = statusEvents.map((value, position) => ({ value, position })).filter(item => item.value.status === "pregnant")
      .sort((a, b) => a.value.day.localeCompare(b.value.day)).at(-1)?.position;
    return (stagedDetails?.eventIndex === index ? stagedDetails : undefined) ?? event?.details ?? (index === latest ? linkedPause : undefined);
  };
  const detailRows = (eventDay: string, index: number) => [ 
    { label: "Discovery date", date: stagedDetails?.eventIndex === index ? stagedDetails.discoveryDay : eventDay },
    { label: "Last menstrual start", date: detailsFor(index)?.lastPeriod },
    { label: "Conception date", date: detailsFor(index)?.conception },
    { label: "Estimated delivery date", date: detailsFor(index)?.dueDate },
  ];
  const pencil = (label: string, onPress: () => void) =>
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={onPress}
      style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
      <SymbolView name={{ ios: "pencil", android: "edit", web: "edit" }} size={21} tintColor={theme.colors.text} />
    </Pressable>;
  const startLoss = () => {
    setOutcome("ended"); setOutcomeDay(""); setEstimateSelected(false);
    setEstimateDay(addDays(today, 35)); setStage("outcome");
  };
  const removeReport = stage === "home" && !closed && !reportMode && !!savedReport;
  const showHistory = !reportMode && stage === "home" && !editingReport;
  const editingFooter = stage === "home" && (reportMode || editingReport || lateDirty || !!stagedTests || removedLateDays.length > 0);
  const closedReports = atReport.filter(([, report]) => report.resolved);
  const verse = verses[Math.abs(daysBetween("2000-01-01", day)) % verses.length];
  return <EditSheet primary onBack={canBack ? goBack : undefined} historyDepth={historyDepth}
    title={stage === "outcome" && outcome === "ended" ? "Pregnancy loss" : stage === "history" ? "Pregnancy history" : reportMode ? "Missed period / Possible pregnancy" : "Pregnancy tracking"}
    titleSuffix={stage === "outcome" && outcome === "ended" ? undefined : activeReport ? <Text style={{ fontStyle: "italic", color: theme.colors.text }}> — Active</Text> : undefined}
    titleIcon={stage === "outcome" && outcome === "ended" &&
      <SymbolView name={{ ios: "heart.slash", android: "heart_broken", web: "heart_broken" }} size={27} tintColor={theme.colors.rose} />}
    headerAction={!reportMode && stage === "home" && savedReport && !savedReport.resolved &&
      <Pressable accessibilityRole="button" accessibilityLabel="Edit pregnancy tracking" accessibilityState={{ selected: editingReport }}
        disabled={busy} onPress={() => setEditingReport(true)} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
        <SymbolView name={{ ios: "pencil", android: "edit", web: "edit" }} size={26} tintColor={theme.colors.text} />
      </Pressable>}
    busy={busy} onClose={onClose}
    footer={stage === "outcome" ? <View style={[g.tagRow, { justifyContent: "flex-end" }]}>
      <ActionButton disabled={busy} onPress={goBack}>Cancel</ActionButton>
      <ActionButton variant="primary" disabled={busy} onPress={() => finish(outcome === "ended" && estimateSelected)}>
        {outcome === "ended" ? "Record loss" : "Save and pause predictions"}
      </ActionButton>
    </View> : stage === "details" && confirmed ? <View style={[g.tagRow, { justifyContent: "flex-end" }]}>
      <ActionButton disabled={busy} onPress={goBack}>Cancel</ActionButton>
      <ActionButton variant="primary" disabled={busy} onPress={() => saveDetails()}>Save details</ActionButton>
    </View> : editingFooter || removeReport || showHistory ? <View style={[g.tagRow, { justifyContent: "flex-end", alignItems: "center" }]}>
      {removeReport && <ActionButton variant="quiet" style={{ marginRight: showHistory ? 0 : "auto" }} disabled={busy} onPress={() => setEndDialog(true)}
        leading={<SymbolView name={{ ios: "trash", android: "delete_outline", web: "delete_outline" }} size={18} tintColor={theme.colors.text} />}>
        Remove this report
      </ActionButton>}
      {showHistory && <ActionButton variant="quiet" style={{ marginRight: "auto", paddingHorizontal: 6 }} onPress={() => setStage("history")}
        leading={<SymbolView name={{ ios: "clock.arrow.circlepath", android: "history", web: "history" }} size={15} tintColor={theme.colors.text} />}>
        <Text style={g.caption}>View history</Text>
      </ActionButton>}
      {editingFooter && <>
        <ActionButton disabled={busy} onPress={onClose}>Cancel</ActionButton>
        <ActionButton disabled={busy || editingDetails} variant="primary" onPress={saveChanges}>Save changes</ActionButton>
      </>}
    </View> : undefined}>
    <View style={g.stack}>
      {reopenDialog && <DecisionDialog title="This pregnancy report was resolved"
        message="Reopen it to change this status?" confirmLabel="Reopen and apply change" onCancel={() => setReopenDialog(null)}
        onConfirm={() => { setReopen(true); setReopenDialog(null); reopenDialog(); }} />}
      {blockedReopen && <DecisionDialog title="Another pregnancy report is active"
        message="Close or delete the current report before reopening this one." confirmLabel={reportMode && !onOpenTracker ? "OK" : "Go to active report"}
        onConfirm={() => { setBlockedReopen(false); if (reportMode) onOpenTracker?.(); else { setSelectedReport(undefined); setStage("home"); } }}
        onCancel={() => setBlockedReopen(false)} />}
      {deleteHistory && <DecisionDialog title="Delete this pregnancy report?"
        message="This will remove the report and its logged entries." confirmLabel="Delete report"
        onConfirm={() => { setDeleteHistory(false); void run(s => finishPregnancyReport(s, key, "delete", today, true)); }}
        onCancel={() => setDeleteHistory(false)} />}
      {endDialog && <DecisionDialog title="Close or delete this report?" tiles
        message="Save this report to history or delete it and its entries."
        choices={[{ label: "Save to history", onSelect: () => endReport("archive") },
          { label: "Delete report", danger: true, onSelect: () => endReport("delete") }]} onCancel={() => setEndDialog(false)} />}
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
        {!reportMode && statusHeading && <Text style={[g.sectionHeading, { fontSize: 22 }]}>Pregnancy status · {statusHeading}</Text>}
        {savedReport?.resolved && <Text style={g.label}>{savedReport.outcome === "archived" ? "Saved to history" : savedReport.outcome === "birth" ? "Baby was born" : savedReport.outcome === "ended" ? "Pregnancy ended" : savedReport.outcome === "cycleResumed" ? "Cycle tracking resumed" : "I’m not pregnant"}</Text>}
        {((!editingReport || closed) && (visibleLateDays.some(date => !reportMode || date === day) || visibleTests.length > 0 || statusEvents.length > 0)) && (
          <View style={[g.card, { borderRadius: theme.radius.sm, gap: 6 }]}>
            {[
              ...visibleLateDays.filter(date => !reportMode || date === day).map(date => ({
                date, title: "Late period", edit: undefined, eventIndex: undefined, pregnant: false, detail: savedReport ? [
                  expectedForLateDay(savedReport, date) && "Expected " + dateLabel(expectedForLateDay(savedReport, date)!),
                  savedReport.lastMenstrualStartsByDay?.[date] && (savedReport.lastMenstrualStartsByDay[date].estimated ? "Estimated last menstrual start " : "Last menstrual start ") +
                    dateLabel(savedReport.lastMenstrualStartsByDay[date].day),
                ].filter(Boolean).join(" · ") : "", kind: "late",
              })),
              ...visibleTests.map(({ test }) => ({ date: test.day, title: "Pregnancy test", kind: "test", edit: undefined, eventIndex: undefined, pregnant: false,
                detail: testResultLabels[test.result] + (test.type ? ` · ${pregnancyTestTypes[test.type]}` : "") })),
              ...statusEvents.flatMap((event, position) => reportMode && event.day !== day ? [] : [{
                date: event.day, title: pregnancyStatusLabels[event.status], detail: "", kind: "status", eventIndex: position, pregnant: event.status === "pregnant",
                edit: reportMode && closed && event.status !== "ended" && event.status !== "birth"
                  ? { event, position } : undefined,
              }]),
            ].sort((a, b) => a.date.localeCompare(b.date)).map(({ date, title, detail, kind, edit, eventIndex, pregnant }, index) =>
              <View key={index}>
                {index > 0 && <View style={insetDivider} />}
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8 }}>
                  {kind === "test" && <PregnancyTestIcon size={32} />}
                  {pregnant && <PregnancyIcon size={28} color={theme.colors.text} />}
                  <View style={{ flex: 1 }}>
                    <Pressable disabled={!edit} accessibilityRole={edit ? "button" : undefined}
                      onPress={edit ? () => selectEvent(edit.event, edit.position) : undefined}>
                      <Text style={g.body}>
                        <Text style={{ fontSize: 17, fontWeight: "600" }}>{title}</Text>
                        {" · "}{kind === "late" ? "Reported " : ""}{dateLabel(date)}
                      </Text>
                    </Pressable>
                    {!!detail && <Text style={[g.body, { fontStyle: "italic" }]}>{detail}</Text>}
                  </View>
                  {edit && trash("Remove pregnancy status", () => removeEvent(edit.position))}
                </View>
                {pregnant && eventIndex !== undefined && <>
                  <ActionButton variant="quiet" onPress={() => setExpandedDetails(expandedDetails === eventIndex ? undefined : eventIndex)}>
                    {expandedDetails === eventIndex ? "Hide details" : "View details"}
                  </ActionButton>
                  {expandedDetails === eventIndex && detailRows(date, eventIndex).map(({ label, date: value }) =>
                    <View key={label} style={{ flexDirection: "row", justifyContent: "space-between", gap: 8, paddingVertical: 4 }}>
                      <Text style={[g.body, { flex: 1 }]}>{label}</Text><Text style={{ color: theme.colors.text }}>{value ? dateLabel(value) : "—"}</Text>
                    </View>)}
                  {expandedDetails === eventIndex && !reportMode && confirmed && !closed &&
                    pencil("Edit pregnancy details", () => setStage("details"))}
                </>}
              </View>)}
          </View>
        )}
        {stage === "home" && !closed && (reportMode || editingReport || !late) && (
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Pressable accessibilityRole="button" accessibilityState={{ selected: lateDraft.selected }} disabled={busy}
                onPress={() => lateDraft.selected && !lateExpanded ? setLateExpanded(true) : toggleLate()}
                style={[g.outlineButton, { flex: 1 }, lateDraft.selected && { backgroundColor: theme.colors.primaryAction }]}>
                <Text style={[g.body, { fontSize: 17 }, lateDraft.selected && { color: theme.colors.primaryActionText }]}>
                  I’m late{lateDraft.selected ? " ✓" : ""}
                </Text>
              </Pressable>
              {lateDraft.selected && !lateExpanded && pencil("Edit missed period", () => setLateExpanded(true))}
            </View>
            {!reportMode && editingReport && visibleLateDays.filter(date => date !== lateDraft.original).map(date =>
              <View key={date} style={centered}>
                {option(dateLabel(date), false, () => { editLate(date); setLateExpanded(true); }, lateDirty)}
                <ModalCloseButton label={`Remove late period reported ${dateLabel(date)}`} disabled={busy}
                  onPress={() => setRemovedLateDays(previous => [...previous, date])} />
              </View>)}
            {lateDraft.selected && lateExpanded && <>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <View style={{ flex: 1, minWidth: 130 }}>
                  {dateInput("Missed expected period", lateDraft.expected || limits.suggested, date => {
                    setLateDraft({ ...lateDraft, expected: date }); setLateDirty(true);
                  }, { minDate: limits.min, maxDate: limits.max })}
                </View>
                <View style={{ flex: 1, minWidth: 130 }}>
                  {dateInput(lateStart?.estimated ? "Last menstrual start (estimated)" : "Last menstrual start",
                    lateStart?.day ?? "", date => { setLateStart(date ? { day: date } : undefined); setLateDirty(true); },
                    { optional: true, maxDate: addDays(lateDraft.expected || limits.suggested, -1) })}
                </View>
              </View>
              {!confirmed && !postpartum && <View style={[g.tagRow, { justifyContent: "space-between" }]}>
                <Text style={[g.body, { flexGrow: 1, flexBasis: 240, fontStyle: "italic" }]}>
                  Would you like to continue with cycle predictions or pause them for now? —
                </Text>
                {[true, false].map(pause => {
                  const selected = lateDraft.pause === pause;
                  const color = selected ? theme.colors.primaryActionText : theme.colors.text;
                  return <Pressable key={String(pause)} accessibilityRole="button" accessibilityLabel={pause ? "Pause cycle predictions" : "Keep tracking"}
                    accessibilityState={{ selected }} disabled={busy}
                    style={[g.outlineButton, { flexDirection: "row", gap: 6 }, selected && { backgroundColor: theme.colors.primaryAction }]}
                    onPress={() => { setLateDraft({ ...lateDraft, pause, expected: lateDraft.expected || limits.suggested }); setLateDirty(true); }}>
                    <Text style={[g.body, { color }]}>{pause ? "Pause" : "Keep tracking"}</Text>
                    <PregnancyStatusIcon name={pause ? "pause" : "resume"} color={color} />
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
        {stage === "home" && !closed && <>
          <View style={[g.tagRow, { justifyContent: "flex-start" }]}>
            <Text style={g.body}>Tests</Text>
            <Text style={[g.body, { fontStyle: "italic" }]}>— {visibleTests.length ? `${visibleTests.length} ${visibleTests.length === 1 ? "test" : "tests"} recorded` : "No tests recorded"}</Text>
          </View>
          <Pressable accessibilityRole="button" accessibilityState={{ disabled: busy || !!testDraft }} disabled={busy || !!testDraft}
            onPress={() => { setEditingReport(true); chooseTest(); }} style={[g.tagRow, { alignSelf: "flex-start", opacity: testDraft ? 0.5 : 1 }]}>
            <View style={{ borderWidth: 1, borderStyle: "dashed", borderColor: theme.colors.text, borderRadius: 12,
              width: 22, height: 22, alignItems: "center", justifyContent: "center" }}><Text style={g.body}>+</Text></View>
            <Text style={g.body}>Add Test</Text>
          </Pressable>
          {testDraft && testDraft.index === undefined && testForm}
          {editingReport && [...visibleTests].sort((a, b) => b.test.day.localeCompare(a.test.day) || b.position - a.position)
            .map(({ test, position }) => testDraft?.index === position ? <View key={position}>{testForm}</View> :
              <View key={position} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Pressable accessibilityRole="button" disabled={busy || !!testDraft} onPress={() => chooseTest(position)}
                  style={[g.outlineButton, { flex: 1, flexDirection: "row", alignItems: "center", gap: 8 }]}>
                  <PregnancyTestIcon size={28} />
                  <Text style={[g.body, { flex: 1 }]}>{dateLabel(test.day)} · {testResultLabels[test.result]}{test.type ? ` · ${pregnancyTestTypes[test.type]}` : ""}</Text>
                </Pressable>
                {!testDraft && pencil("Edit pregnancy test", () => chooseTest(position))}
                {trash("Remove pregnancy test", () => setStagedTests(allTests.filter((_, i) => i !== position)), !!testDraft)}
              </View>)}
          <View style={insetDivider} />
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            <Text style={[g.sectionHeading, { flex: 1 }]}>Pregnancy status</Text>
            {!reportMode && editingReport && pencil("Edit pregnancy status", () => setStatusExpanded(!statusExpanded))}
          </View>
          {(reportMode || !savedReport || statusExpanded || !editingReport) && <View style={[g.tagRow, { justifyContent: "space-between" }]}>
            {(["pregnant", "unsure", "notPregnant"] as const)
              .filter(choice => choice === "pregnant" || !!savedReport && !closed || !!stagedTests?.length || lateDraft.selected)
              .map(choice => choiceButton(pregnancyStatusLabels[choice], (status ?? currentStatus?.event.status) === choice,
                () => { if (!status && selectedStatus === undefined && currentStatus?.event.status === choice) return; setEditingReport(true); setStatusExpanded(true); setStatus(status === choice ? undefined : choice); }))}
          </View>}
          {status && statusExpanded && dateRow("Discovery date", statusDay, setStatusDay)}
          {selectedStatus !== undefined && <ActionButton variant="quiet"
            onPress={() => { setSelectedStatus(undefined); setStatus(undefined); setStatusDay(day); }}>Cancel status edit</ActionButton>}
          {status === "notPregnant" && selectedStatus === undefined && (needsResume || confirmed) && <View style={centered}>
            {option("Wait until I log my next cycle", !resumeLastCycle, () => setResumeLastCycle(false))}
            {option("Resume from my last cycle", resumeLastCycle, () => setResumeLastCycle(true))}
          </View>}

        </>}
        {stage === "home" && !reportMode && (confirmed || postpartum) && (!existing?.reportKey || existing.reportKey === key) &&
          button(postpartum ? "Postpartum details" : "Pregnancy outcomes", () => setStage("details"))}
        {stage === "home" && editingReport && !closed && statusEvents.map((event, index) =>
          (!reportMode || event.day === day) && (event.status !== "ended" && event.status !== "birth") &&
          <View key={index} style={{ width: "100%", backgroundColor: theme.colors.roseWash, paddingHorizontal: 8, paddingVertical: 2 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              {event.status === "pregnant" && <PregnancyIcon size={24} color={theme.colors.text} />}
              <Text style={[g.body, { flex: 1, fontSize: 17 }]}>{pregnancyStatusLabels[event.status]} · {dateLabel(event.day)}</Text>
              {!editingDetails && pencil("Edit pregnancy status entry", () => selectEvent(event, index))}
              {trash("Remove pregnancy status", () => removeEvent(index), editingDetails)}
            </View>
            {event.status === "pregnant" && <>
              <ActionButton variant="quiet" disabled={editingDetails} onPress={() => setExpandedDetails(expandedDetails === index ? undefined : index)}>
                {expandedDetails === index ? "Hide details" : "View details"}
              </ActionButton>
              {expandedDetails === index && (editingDetails ? <>
                {detailsFields}
                <View style={[g.tagRow, { justifyContent: "flex-end" }]}>
                  <ActionButton onPress={() => setEditingDetails(false)}>Cancel</ActionButton>
                  <ActionButton variant="primary" onPress={() => saveDetails(true)}>Save changes</ActionButton>
                </View>
              </> : <>
                {detailRows(event.day, index).map(({ label, date: value }) => <View key={label}
                  style={{ flexDirection: "row", justifyContent: "space-between", gap: 8, paddingVertical: 4 }}>
                  <Text style={g.body}>{label}</Text><Text style={g.caption}>{value ? dateLabel(value) : "—"}</Text>
                </View>)}
                {confirmed && (!existing?.reportKey || existing.reportKey === key) && pencil("Edit pregnancy details", () => {
                  setDiscoveryDay(stagedDetails?.eventIndex === index ? stagedDetails.discoveryDay : event.day);
                  setLastPeriod(detailsFor(index)?.lastPeriod ?? "");
                  setConception(detailsFor(index)?.conception ?? "");
                  setDueDate(detailsFor(index)?.dueDate ?? "");
                  setEditingDetails(true);
                })}
              </>)}
            </>}
          </View>)}
        {closed && !reportMode && <>
          <ActionButton style={{ opacity: canReopenPregnancy(onboarding, key) ? 1 : 0.5 }}
            onPress={() => {
              if (!canReopenPregnancy(onboarding, key)) { setBlockedReopen(true); return; }
              void run(s => applyPregnancyEdit(s, { key, today, reopen: true, removedLateDays: [], resumeLastCycle: false }));
            }}>Reopen report</ActionButton>
          <ActionButton onPress={() => setDeleteHistory(true)}>Delete report</ActionButton>
        </>}
      </>}
      {stage === "details" && <>
        {justConfirmed && <View style={g.card}>
          <Text style={g.body}>Wishing you peace and joy on this journey.</Text>
          <Text style={g.body}>{verse.text}</Text>
          <Text style={g.scriptureReference}>{verse.reference} · KJV</Text>
        </View>}
        <Text style={g.body}>{(existing?.status === "postpartum" || legacyPostpartum) ? "Postpartum tracking · predictions paused" : "Pregnancy tracking is active. We'll hold off on ordinary cycle predictions."}</Text>
        {confirmed && detailsFields}
        {existing?.birthDate && <Text style={g.caption}>Birth date · {dateLabel(existing.birthDate)}</Text>}
        {(existing?.status === "postpartum" || legacyPostpartum) ? button("Resume when I log my next cycle", () => void run(s => {
          const p = active(s) ?? { from: today, status: "postpartum" as const };
          return { trackingPauses: replaceActive(s, { ...p, status: "ended", through: today, returnEstimate: false }), postpartum: false, breastfeeding: false, pregnant: false };
        })) : <>
          <View style={g.tagRow}>{button("Baby was born", () => { setOutcome("postpartum"); setOutcomeDay(today); setStage("outcome"); })}
          <ActionButton disabled={busy} leading={<SymbolView name={{ ios: "heart.slash", android: "heart_broken", web: "heart_broken" }} size={20} tintColor={theme.colors.rose} />} onPress={startLoss}>Pregnancy ended</ActionButton></View>
        </>}
      </>}
      {stage === "outcome" && <>
        <Text style={g.body}>{outcome === "ended" ? "We're sorry things didn't go as hoped. You don't need to share any details. Take the time you need." : "Ordinary cycle estimates will remain paused during postpartum tracking."}</Text>
        {dateInput(outcome === "ended" ? "Approximate date pregnancy ended (optional)" : "Birth date (optional)", outcomeDay, setOutcomeDay, { minDate: existing?.from, optional: true })}
        {outcome === "ended" && <>
          <View style={[g.tagRow, { justifyContent: "space-between" }]}>
            {choiceButton("Wait until I log my next cycle", !estimateSelected, () => setEstimateSelected(false))}
            {choiceButton("Start a tentative prediction", estimateSelected, () => setEstimateSelected(true))}
          </View>
          {estimateSelected && dateInput("Tentative prediction date", estimateDay, setEstimateDay,
            { minDate: addDays(today, 1), maxDate: addDays(today, 365), future: true })}
        </>}
      </>}

    </View>
  </EditSheet>;
}
