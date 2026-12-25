import { recordPregnancyOutcome, type OutcomeTarget } from "@/utils/pregnancyOutcome";
import { randomUUID } from "expo-crypto";
import { PregnancyTestEditor, type TestDraft } from "./PregnancyTestEditor";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { useAppTheme } from "./ThemeProvider";
import { useCycleData } from "./CycleDataProvider";
import { useToday } from "./useToday";
import { expectedForLateDay, finishPregnancyReport, lateDateLimits, reportOwnsPossiblePause } from "@/utils/pregnancyReportEdits";
import { applyPregnancyEdit, canReopenPregnancy, pregnancyReviewDate, pregnancyStatusForDay, pregnancyStatusEvents, type PregnancyEdit } from "@/utils/pregnancyEdits";
import { ActionButton } from "./ActionButton";
import { DatePickerField } from "./DatePickerDialog";
import { Text } from "./Themed";
import { addDays, daysBetween, parseDate } from "@/utils/cycle";
import { cycleSchedule } from "@/utils/cycleModel";
import { effectiveTrackingSettings } from "@/utils/cycleAnchors";
import { pregnancyReportKey, reportVisibleOnDay, reportLateDays, type PregnancyStatusEvent, type CycleOnboarding, type PregnancyReport, type PregnancyTest, type TrackingPause } from "@/utils/onboarding";
import verses from "@/data/pregnancy-verses.json";

type Stage = "home" | "details" | "outcome" | "history" | "archived";
export const active = (s: CycleOnboarding) => s.trackingPauses?.find(p => !p.through);
export const replaceActive = (s: CycleOnboarding, next: TrackingPause) => [...(s.trackingPauses ?? []).filter(p => !!p.through && p.from !== next.from), next].sort((a,b) => a.from.localeCompare(b.from));
const dateLabel = (d: string) => parseDate(d).toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });

export type PregnancyMenuProps = {
  day: string; onClose: () => void; reportMode?: boolean; preview?: CycleOnboarding; showDetails?: boolean;
  onApply?: (edit: PregnancyEdit) => void;
  onOpenTracker?: () => void;
};

export function usePregnancyReportEditor({ day, onClose, reportMode = false, preview, onApply, onOpenTracker,
  showDetails = false, owner, setOwner }: PregnancyMenuProps & { owner?: string; setOwner: (key: string) => void }) {
  const { data, onboarding: persistedSettings, changeTrackingSettings, pregnancyConflict, reviewPregnancyConflict } = useCycleData();
  const onboarding = preview ?? persistedSettings;
  const { styles: g, theme } = useAppTheme();
  const today = useToday(), effective = effectiveTrackingSettings(data, onboarding, today), existing = active(effective);
  const [selectedReport, setSelectedReport] = useState<string>();
  const [outcomeTarget, setOutcomeTarget] = useState<OutcomeTarget>();
  const openKey = existing?.reportKey ?? Object.keys(onboarding.pregnancyReports ?? {}).sort().reverse()
    .find(id => !onboarding.pregnancyReports?.[id].resolved);
  const [initialKey] = useState(() => owner ?? (reportMode ? pregnancyReportKey(onboarding, day) : undefined) ?? openKey ?? day);
  const key = selectedReport ?? initialKey;
  const savedReport = onboarding.pregnancyReports?.[key];
  const savedTests = savedReport?.tests ?? (onboarding.pregnancyTests ?? []).filter(t => t.day === key);
  const lateDays = savedReport ? reportLateDays(savedReport, key) : [];
  const [removedLateDays, setRemovedLateDays] = useState<string[]>([]);
  const visibleLateDays = lateDays.filter(date => !removedLateDays.includes(date));
  const activeLateDay = lateDays.filter(date => !reportMode || date <= day).sort().at(-1);
  const late = reportMode ? !!activeLateDay && !!savedReport && reportVisibleOnDay(savedReport, day) &&
    (activeLateDay === day || !savedReport.resolved) : lateDays.length > 0;
  const [stagedTests, setStagedTests] = useState<PregnancyTest[]>();
  const allTests = stagedTests ?? savedTests;
  const otherTestOwners = reportMode ? Object.entries(onboarding.pregnancyReports ?? {}).filter(([id, report]) =>
    id !== key && reportVisibleOnDay(report, day) && report.tests?.some(test => test.day === day)) : [];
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
  const [statusId] = useState(randomUUID);
  const [statusExpected, setStatusExpected] = useState<string>();
  const [statusLastStart, setStatusLastStart] = useState<string>();
  const [acknowledgedBackdate, setAcknowledgedBackdate] = useState(false);
  const [testError, setTestError] = useState(false);
  const closed = !!savedReport?.resolved && !reopen;
  const savedEvents = pregnancyStatusEvents(onboarding, key);
  const statusEvents = statusEventsDraft ?? savedEvents;
  const currentStatus = pregnancyStatusForDay(onboarding, reportMode ? day : today, key);
  const statusHeading = currentStatus && { pregnant: "Pregnant", unsure: "Uncertain", notPregnant: "Not pregnant",
    ended: "Pregnancy loss", birth: "Birth recorded" }[currentStatus.event.status];
  const lateContextDay = lateDays.filter(date => !reportMode || date <= day).sort().at(-1);
  const recordedExpected = savedReport && (lateContextDay && expectedForLateDay(savedReport, lateContextDay) || savedReport.expectedPeriod);
  const recordedStart = lateContextDay ? savedReport?.lastMenstrualStartsByDay?.[lateContextDay]?.day : undefined;
  const hideLate = confirmed && (!reportMode || day >= (existing?.confirmedOn ?? currentStatus?.event.day ?? day));
  const reviewDue = !reportMode && !closed && currentStatus?.event.status === "pregnant" && today >= pregnancyReviewDate(currentStatus.event.day);
  const [status, setStatus] = useState<PregnancyEdit["status"]>();
  const [resumeLastCycle, setResumeLastCycle] = useState(false);
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const [detailsExpected, setDetailsExpected] = useState(recordedExpected ?? "");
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
    selected: late, original: reportMode ? (late ? activeLateDay : undefined) : lateDays.at(-1),
    day: reportMode ? (late ? activeLateDay ?? day : day) : lateDays.at(-1) ?? today,
    expected: late && savedReport ? expectedForLateDay(savedReport, reportMode ? activeLateDay! : lateDays.at(-1)!) ?? "" : "",
    pause: reportOwnsPossiblePause(onboarding, key) || savedReport?.decision === "pause",
  }));
  const inferStart = (expected: string) => {
    const event = cycleSchedule(data, { ...onboarding, trackingPauses: [], pregnant: false, pregnancyIntent: "unsure" }, today)
      .events.filter(event => event.kind === "menstrual" && event.day < expected).at(-1);
    return event ? { day: event.day, estimated: !event.recorded || undefined } : undefined;
  };
  const [lateStart, setLateStart] = useState(() => {
    const reported = reportMode ? activeLateDay : lateDays.at(-1);
    return reported && savedReport ? savedReport.lastMenstrualStartsByDay?.[reported] ??
      (!savedReport.lastMenstrualStartsByDay ? inferStart(expectedForLateDay(savedReport, reported) ?? reported) : undefined) : undefined;
  });
  const [lateDirty, setLateDirty] = useState(false);
  const limits = lateDateLimits(data, onboarding, lateDraft.day);
  const editLate = (original?: string) => {
    const reported = original ?? (reportMode ? day : today);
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
    catch (failure) { setError(failure instanceof Error && (failure.message.startsWith("This report changed") || failure.message.startsWith("The confirmation date overlaps")) ? failure.message : "Could not save your tracking choice. Please try again."); } finally { setBusy(false); }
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
    if (status && selectedStatus === undefined && statusEvents.some(event => event.day > statusDay) && !acknowledgedBackdate) {
      setError("Confirm that the later status should still apply before saving."); return;
    }
    if (status && status !== "pregnant" && !savedReport && !lateDraft.selected && !(openTest ?? allTests).length) {
      setError("Add a late period or test before choosing this status.");
      return;
    }
    if (status && (!statusDay || !valid(statusDay))) {
      setError("Choose a pregnancy status date through today.");
      return;
    }
    const editedEvents = editStatusEvents();
    if (status === "pregnant" && ((statusExpected && statusExpected > statusDay) ||
        (statusLastStart && (statusLastStart > statusDay || statusExpected && statusLastStart >= statusExpected)))) {
      setError("Check the last menstrual start, expected period, and discovery dates.");
      return;
    }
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
      statusDay, statusId, expectedPeriod: status === "pregnant" ? recordedExpected || statusExpected || undefined : undefined, reopen, statusChanges: editedEvents ? { before: savedEvents, after: editedEvents } : undefined,
      resumeLastCycle, lastPeriod: recordedStart ?? (statusLastStart || undefined) ?? lateStart?.day ?? retainedPeriod, details: stagedDetails,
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
    if (detailsExpected && (!valid(detailsExpected) || detailsExpected > discoveryDay ||
        lastPeriod && lastPeriod >= detailsExpected)) {
      setError("The missed period must follow the last menstrual start and be on or before discovery."); return;
    }
    const details = { expectedPeriod: detailsExpected || undefined, eventIndex: inline ? expandedDetails : undefined, originalEvent: inline && expandedDetails !== undefined ? statusEvents[expandedDetails] : undefined, discoveryDay, lastPeriod: lastPeriod || undefined,
      conception: conception || undefined, dueDate: dueDate || undefined };
    if (inline) {
      setStagedDetails(details);
      setEditingDetails(false);
      return;
    }
    if (onApply) { onApply({ key, today, details, removedLateDays: [], resumeLastCycle }); return; }
    const originalReport = JSON.stringify(savedReport ?? null);
    const originalPause = JSON.stringify(existing ?? null);
    void run((settings, current) => {
      if (JSON.stringify(settings.pregnancyReports?.[key] ?? null) !== originalReport || JSON.stringify(active(current) ?? null) !== originalPause)
        throw new Error("This report changed. Review it before saving.");
      const old = active(current) ?? { from: today, status: legacyPostpartum ? "postpartum" as const : "pregnant" as const };
      const events = [...pregnancyStatusEvents(settings, key)];
      const index = events.map((event, position) => ({ event, position })).filter(({ event }) => event.status === "pregnant")
        .sort((a, b) => a.event.day.localeCompare(b.event.day)).at(-1)?.position;
      if (index !== undefined) events[index] = { ...events[index], day: discoveryDay, details: { lastPeriod: details.lastPeriod, conception: details.conception, dueDate: details.dueDate } };
      return {
        ...(index !== undefined ? reportPatch(settings, report => ({ ...report, statusEvents: events, expectedPeriod: details.expectedPeriod })) : {}),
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
    void run((settings, current) => {
      if (!outcomeTarget || outcomeTarget.key !== key)
        throw new Error("This report changed. Review it before saving the outcome.");
      return recordPregnancyOutcome(settings, current, data, outcomeTarget, {
        type: outcome, day: outcomeDay, today, estimateDay: estimate ? estimateDay : undefined,
      });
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
    if (index === undefined && allTests.length >= 100) { setError("This report can hold up to 100 tests."); return; }
    const existingTest = index === undefined ? undefined : allTests[index];
    setTestDraft({ index, id: existingTest?.id ?? randomUUID(), day: existingTest?.day ?? day, result: existingTest?.result,
      type: existingTest?.type ?? "digital" });
  };
  const collectTest = () => {
    if (!testDraft?.result || !testDraft.type || !valid(testDraft.day) || !testDraft.day) {
      setTestError(true);
      return undefined;
    }
    const { index, id, day: testDay, result, type } = testDraft;
    const test = { id, day: testDay, result, type };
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
    ? statusEvents.map((event, index) => index === selectedStatus ? { ...event, details: undefined, day: statusDay, status, ...(status === "pregnant" && event.details ? { details: event.details } : {}) } : event)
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
  const testForm = testDraft && <PregnancyTestEditor testDraft={testDraft} setTestDraft={setTestDraft}
    today={today} busy={busy} testError={testError} closeTest={closeTest} saveTest={saveTest} />;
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
    {dateRow("Missed expected period", detailsExpected, setDetailsExpected, { optional: true })}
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
    { label: "Missed expected period", date: stagedDetails?.expectedPeriod ?? recordedExpected },
    { label: "Last menstrual start", date: detailsFor(index)?.lastPeriod },
    { label: "Conception date", date: detailsFor(index)?.conception },
    { label: "Estimated delivery date", date: detailsFor(index)?.dueDate },
  ];
  const pencil = (label: string, onPress: () => void) =>
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={onPress}
      style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
      <SymbolView name={{ ios: "pencil", android: "edit", web: "edit" }} size={21} tintColor={theme.colors.text} />
    </Pressable>;
  const captureOutcomeTarget = () => setOutcomeTarget({
    key, report: JSON.stringify(savedReport ?? null), pause: JSON.stringify(existing ?? null),
  });
  const startLoss = () => {
    captureOutcomeTarget();
    setOutcome("ended"); setOutcomeDay(""); setEstimateSelected(false);
    setEstimateDay(addDays(today, 35)); setStage("outcome");
  };
  const removeReport = stage === "home" && !closed && !reportMode && !!savedReport;
  const showHistory = !reportMode && stage === "home" && !editingReport;
  const editingFooter = stage === "home" && (reportMode || editingReport || lateDirty || !!stagedTests || removedLateDays.length > 0);
  const closedReports = Object.entries(onboarding.pregnancyReports ?? {}).filter(([, report]) => report.resolved).sort(([a], [b]) => b.localeCompare(a));
  const verse = verses[Math.abs(daysBetween("2000-01-01", day)) % verses.length];
  return {
    canBack, goBack, historyDepth, stage, outcome, reportMode, activeReport, theme, savedReport, editingReport,
    busy, setEditingReport, onClose, g, finish, estimateSelected, confirmed, saveDetails, editingFooter,
    removeReport, showHistory, setEndDialog, setStage, editingDetails, pregnancyConflict, saveChanges,
    reopenDialog, setReopenDialog, setReopen, blockedReopen, onOpenTracker, setBlockedReopen, setSelectedReport,
    deleteHistory, setDeleteHistory, run, key, today, endDialog, endReport, pendingEdit, setPendingEdit,
    reviewPregnancyConflict, setError, otherTestOwners, lateDirty, stagedTests, testDraft, status,
    statusEventsDraft, stagedDetails, removedLateDays, setOwner, error, closedReports, displayEntries, closed,
    statusExpanded, setStatusExpanded, statusHeading, reviewDue, lateDraft, choiceButton, currentStatus,
    selectedStatus, setStatus, setAcknowledgedBackdate, recordedExpected, data, onboarding, statusDay,
    setStatusExpected, setStatusLastStart, recordedStart, inferStart, day, retainedPeriod, dateRow, setStatusDay,
    statusEvents, acknowledgedBackdate, statusExpected, statusLastStart, hideLate, visibleLateDays, visibleTests,
    insetDivider, selectEvent, trash, removeEvent, setExpandedDetails, expandedDetails, detailRows, pencil, dateLabel,
    late, lateExpanded, setLateExpanded, toggleLate, centered, option, editLate, setRemovedLateDays, dateInput,
    limits, setLateDraft, setLateDirty, lateStart, setLateStart, postpartum, needsResume, resumeLastCycle,
    setResumeLastCycle, chooseTest, testForm, setStagedTests, allTests, setSelectedStatus, existing, button,
    detailsFields, setEditingDetails, setDiscoveryDay, setDetailsExpected, setLastPeriod, detailsFor,
    setConception, setDueDate, justConfirmed, verse, legacyPostpartum, captureOutcomeTarget, setOutcome,
    setOutcomeDay, startLoss, outcomeDay, setEstimateSelected, estimateDay, setEstimateDay,
  };
}
