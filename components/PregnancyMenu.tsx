import { PregnancyReviewNotice } from "./PregnancyReviewNotice";
import { reportReviewSnapshot, type ReportReplacement, type ReviewEntry } from "@/utils/pregnancyReportReview";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { expectedForLateDay, finishPregnancyReport, lateDateLimits } from "@/utils/pregnancyReportEdits";
import { applyPregnancyEdit, canReopenPregnancy } from "@/utils/pregnancyEdits";
import { addDays } from "@/utils/cycle";
import { pregnancyTestTypes, pregnancyStatusLabels } from "@/utils/onboarding";
import { PregnancyIcon, PregnancyStatusIcon, PregnancyTestIcon } from "./PregnancyIcons";
import { testResultLabels } from "./PregnancyTestEditor";
import { ModalCloseButton } from "./ModalCloseButton";
import { DecisionDialog } from "./DecisionDialog";
import { PregnancyStatusDropdown } from "./pregnancyEditorControls";
import { EditSheet } from "./EditSheet";
import { ActionButton } from "./ActionButton";
import { Text } from "./Themed";
import { active, replaceActive, usePregnancyReportEditor, type PregnancyMenuProps } from "./usePregnancyReportEditor";
export { PregnancyIcon } from "./PregnancyIcons";

export function PregnancyMenu(props: PregnancyMenuProps) {
  const [owner, setOwner] = useState<string>();
  const [draft, setDraft] = useState<{ key: string; replacement: ReportReplacement; seed?: ReviewEntry }>();
  const [revision, setRevision] = useState(0);
  const refresh = (key: string) => {
    setOwner(key); setDraft(undefined); setRevision(value => value + 1);
  };
  return <PregnancyReportMenu key={`${draft ? "replacement:" + draft.key : owner ?? "default"}:${revision}`}
    {...props} replacement={draft?.replacement} seed={draft?.seed} owner={draft?.key ?? owner}
    setOwner={setOwner} onSaved={refresh} onReplace={setDraft} />;
}

function PregnancyReportMenu(props: PregnancyMenuProps & {
  owner?: string; setOwner: (key: string) => void; onSaved: (key: string) => void;
  replacement?: ReportReplacement; seed?: ReviewEntry;
  onReplace: (draft: { key: string; replacement: ReportReplacement; seed?: ReviewEntry }) => void;
}) {
  const {
    requestReview, newLate, reviewEntry, setReviewEntry, reviewDismissed, setReviewDismissed,
    canBack, goBack, historyDepth, stage, outcome, reportMode, activeReport, theme, savedReport, editingReport,
    busy, setEditingReport, onClose, g, finish, estimateSelected, confirmed, saveDetails, editingFooter,
    removeReport, showHistory, setEndDialog, setStage, editingDetails, pregnancyConflict, saveChanges,
    reopenDialog, setReopenDialog, setReopen, blockedReopen, onOpenTracker, setBlockedReopen, setSelectedReport,
    deleteHistory, setDeleteHistory, run, key, today, endDialog, endReport, pendingEdit, setPendingEdit,
    reviewPregnancyConflict, setError, otherTestOwners, lateDirty, stagedTests, testDraft, status,
    statusEventsDraft, stagedDetails, removedLateDays, setOwner, error, closedReports, displayEntries, closed,
    statusHeading, reviewDue, canAddAnotherLate, lateDraft, choiceButton, currentStatus,
    selectedStatus, setStatus, setAcknowledgedBackdate, recordedExpected, data, onboarding, statusDay,
    setStatusExpected, setStatusLastStart, recordedStart, inferStart, day, retainedPeriod, dateRow, setStatusDay,
    statusEvents, acknowledgedBackdate, statusExpected, statusLastStart, hideLate, visibleLateDays, visibleTests,
    insetDivider, selectEvent, trash, removeEvent, setExpandedDetails, expandedDetails, detailRows, pencil, dateLabel,
    lateExpanded, setLateExpanded, toggleLate, centered, option, editLate, setRemovedLateDays, dateInput,
    limits, setLateDraft, setLateDirty, lateStart, setLateStart, postpartum, needsResume, resumeLastCycle,
    setResumeLastCycle, chooseTest, testForm, setStagedTests, allTests, setSelectedStatus, existing, button,
    detailsFields, setEditingDetails, setDiscoveryDay, setDetailsExpected, setLastPeriod, detailsFor,
    setConception, setDueDate, justConfirmed, verse, legacyPostpartum, captureOutcomeTarget, setOutcome,
    setOutcomeDay, startLoss, outcomeDay, setEstimateSelected, estimateDay, setEstimateDay,
  } = usePregnancyReportEditor(props);

  const beginDetailsEdit = (index: number) => {
    if (editingDetails || busy) return;
    const event = statusEvents[index];
    if (!event || event.status !== "pregnant") return;
    setExpandedDetails(index);
    setDiscoveryDay(stagedDetails?.eventIndex === index ? stagedDetails.discoveryDay : event.day);
    setDetailsExpected(stagedDetails?.eventIndex === index ? stagedDetails.expectedPeriod ?? "" : recordedExpected ?? "");
    setLastPeriod(detailsFor(index)?.lastPeriod ?? "");
    setConception(detailsFor(index)?.conception ?? "");
    setDueDate(detailsFor(index)?.dueDate ?? "");
    setEditingDetails(true);
  };
  const replacementDay = reportMode ? day : today;
  const showNotice = stage === "home" && !props.replacement && !reviewDismissed && (reviewDue || reviewEntry);
  const dismiss = () => { setReviewDismissed(true); setReviewEntry(undefined); };
  return <EditSheet primary editMode={editingReport && stage === "home" && !closed} aboveTitle={showNotice && <PregnancyReviewNotice opened={dateLabel(key)}
    canStart={replacementDay > key && !onboarding.pregnancyReports?.[replacementDay] &&
      !testDraft && !stagedTests && !statusEventsDraft && !stagedDetails && !removedLateDays.length}
    onKeep={dismiss} onDismiss={dismiss}
    onReplace={action => props.onReplace({ key: replacementDay, seed: reviewEntry,
      replacement: { key, action, snapshot: reportReviewSnapshot(onboarding, key) } })} />} onBack={canBack ? goBack : undefined} historyDepth={historyDepth}
    title={props.replacement && stage === "home" ? "New pregnancy report" : stage === "outcome" && outcome === "ended" ? "Pregnancy loss" : stage === "history" ? "Pregnancy history" : reportMode ? "Missed period / Possible pregnancy" : "Pregnancy tracking"}
    titleSuffix={stage === "outcome" && outcome === "ended" ? undefined : activeReport ? <Text style={{ fontStyle: "italic", color: theme.colors.text }}> — {onboarding.trackingPauses?.some(pause => pause.from <= today && !pause.through && pause.status === "pending") ? "Paused" : "Active"}</Text> : undefined}
    titleIcon={stage === "outcome" && outcome === "ended" &&
      <SymbolView name={{ ios: "heart.slash", android: "heart_broken", web: "heart_broken" }} size={27} tintColor={theme.colors.rose} />}
    headerAction={!reportMode && stage === "home" && !savedReport?.resolved &&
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
    </View> : editingFooter || removeReport || showHistory ? <View style={{ gap: theme.spacing.xs }}>
      <View style={[g.tagRow, { justifyContent: "flex-end", alignItems: "center" }]}>
      {showHistory && <ActionButton variant="quiet" style={{ marginRight: "auto", paddingHorizontal: 6 }} onPress={() => setStage("history")}
        leading={<SymbolView name={{ ios: "clock.arrow.circlepath", android: "history", web: "history" }} size={15} tintColor={theme.colors.text} />}>
        <Text style={g.caption}>View history</Text>
      </ActionButton>}
      {editingFooter && <>
        <ActionButton disabled={busy} onPress={reportMode ? onClose : () => props.onSaved(key)}>Cancel</ActionButton>
        <ActionButton disabled={busy || editingDetails || pregnancyConflict} variant="primary" onPress={saveChanges}>Save changes</ActionButton>
      </>}
      </View>
      {removeReport && <ActionButton variant="quiet" style={{ alignSelf: "flex-start", paddingLeft: 0 }} disabled={busy} onPress={() => setEndDialog(true)}
        leading={<SymbolView name={{ ios: "trash", android: "delete_outline", web: "delete_outline" }} size={18} tintColor={theme.colors.text} />}>
        Delete report
      </ActionButton>}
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
      {endDialog && <DecisionDialog title="Close or delete this report?" tiles illustratedTiles
        message="Save this report to history or delete it and its entries."
        choices={[{ label: "Save to history and close report", icon: color => <SymbolView name={{ ios: "archivebox", android: "archive", web: "archive" }} size={34} tintColor={color} />, onSelect: () => endReport("archive") },
          { label: "Delete report", icon: color => <SymbolView name={{ ios: "trash", android: "delete_outline", web: "delete_outline" }} size={34} tintColor={color} />, danger: true, onSelect: () => endReport("delete") }]} onCancel={() => setEndDialog(false)} />}
      {pendingEdit && <DecisionDialog title="How would you like to resume cycle tracking?"
        choices={[{ label: "Wait until I log my next cycle", onSelect: () => { setPendingEdit(null); pendingEdit(false); } },
          { label: "Resume from my last cycle", onSelect: () => { setPendingEdit(null); pendingEdit(true); } }]}
        onCancel={() => setPendingEdit(null)} />}
      {pregnancyConflict && <View style={g.stack}>
        <Text accessibilityRole="alert" style={g.errorText}>This pregnancy report changed on another device. Review the synced report before reapplying your changes.</Text>
        <ActionButton onPress={() => void reviewPregnancyConflict().then(onClose).catch(() => setError("Could not load the synced report. Try again."))}>
          Review synced report
        </ActionButton>
      </View>}
      {stage === "home" && otherTestOwners.length > 0 && !lateDirty && !stagedTests && !testDraft && !status &&
        !statusEventsDraft && !stagedDetails && !removedLateDays.length &&
        <View style={g.stack}>{otherTestOwners.map(([id]) => <ActionButton key={id} onPress={() => setOwner(id)}>
          { "View tests in report from " + dateLabel(id) }
        </ActionButton>)}</View>}
      {!!error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
      {stage === "history" && <View style={g.stack}>
        {!closedReports.length && <Text style={g.body}>No past pregnancies logged.</Text>}
        {closedReports.map(([id]) => <ActionButton key={id} onPress={() => { setSelectedReport(id); setStage("archived"); }}>
          {dateLabel(id)}
        </ActionButton>)}
      </View>}
      {displayEntries && <>
        <PregnancyStatusDropdown value={status ?? currentStatus?.event.status ?? "unsure"}
          label={status ? pregnancyStatusLabels[status] : statusHeading === "Uncertain" ? "Undetermined" : statusHeading ?? "Undetermined"}
          disabled={closed || busy || stage !== "home"} showUndetermined={!statusHeading || statusHeading === "Uncertain"}
          allowNotPregnant={!!(savedReport || stagedTests?.length || lateDraft.selected)}
          onChange={choice => {
            if (choice !== "pregnant" && choice !== "notPregnant" || selectedStatus === undefined && currentStatus?.event.status === choice) {
              setStatus(undefined); return;
            }
            setEditingReport(true); setAcknowledgedBackdate(false); setStatus(choice);
            if (choice === "pregnant" && selectedStatus === undefined) {
              requestReview("pregnant");
              const expected = recordedExpected ?? (lateDraft.expected || lateDateLimits(data, onboarding, statusDay).suggested);
              setStatusExpected(expected || undefined);
              setStatusLastStart(recordedStart ?? lateStart?.day ?? (expected ? inferStart(expected)?.day : retainedPeriod));
            }
          }} />
        {status && stage === "home" && dateRow("Discovery date", statusDay, date => {
          setStatusDay(date); setAcknowledgedBackdate(false);
        })}
        {stage === "home" && status && statusEvents.some(event => event.day > statusDay) && selectedStatus === undefined &&
          <ActionButton selected={acknowledgedBackdate} onPress={() => setAcknowledgedBackdate(!acknowledgedBackdate)}>
            Keep the later status in effect
          </ActionButton>}
        {stage === "home" && status === "pregnant" && !confirmed && selectedStatus === undefined && <>
          {(!recordedExpected || recordedExpected > statusDay) && dateRow("Missed expected period", statusExpected ?? "", date => setStatusExpected(date), { optional: true })}
          {(!recordedStart || recordedStart > statusDay || !!statusExpected && recordedStart >= statusExpected) && dateRow("Last menstrual start", statusLastStart ?? "", date => setStatusLastStart(date), { optional: true })}
        </>}
        {hideLate && stage === "home" && !closed && <View style={g.stack}>
          {[
            { label: "Missed expected period", value: recordedExpected },
            { label: "Last menstrual start", value: recordedStart ?? currentStatus?.details?.lastPeriod },
          ].map(({ label, value }) => <View key={label} style={[g.row, { alignItems: "center" }]}>
            <Text style={[g.body, { flex: 1 }]}>{label}</Text>
            <Text style={[g.body, !value && { fontStyle: "italic" }]}>{value ? dateLabel(value) : "— Undefined"}</Text>
          </View>)}
        </View>}
        {savedReport?.resolved && <Text style={g.label}>{savedReport.outcome === "archived" ? "Saved to history" : savedReport.outcome === "birth" ? "Baby was born" : savedReport.outcome === "ended" ? "Pregnancy ended" : savedReport.outcome === "cycleResumed" ? "Cycle tracking resumed" : "I’m not pregnant"}</Text>}
        {stage === "home" && !closed && !hideLate && status !== "pregnant" && (
          <View style={{ gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Pressable accessibilityRole="button" accessibilityState={{ selected: lateDraft.selected }} disabled={busy}
                onPress={() => {
                  if (lateDraft.selected && !lateExpanded) { setEditingReport(true); setLateExpanded(true); }
                  else toggleLate();
                }}
                style={[g.outlineButton, { flex: 1 }, lateDraft.selected && { backgroundColor: theme.colors.primaryAction }]}>
                <Text style={[g.body, { fontSize: 17 }, lateDraft.selected && { color: theme.colors.primaryActionText }]}>
                  I’m late{lateDraft.selected ? " ✓" : ""}
                </Text>
              </Pressable>
              {lateDraft.selected && !lateExpanded && pencil("Edit missed period", () => { setEditingReport(true); setLateExpanded(true); })}
            </View>
            {canAddAnotherLate && !lateDirty && <ActionButton variant="quiet" onPress={() => {
              newLate(); requestReview("late");
            }}>Log another missed period</ActionButton>}
            {!reportMode && editingReport && visibleLateDays.filter(date => date !== lateDraft.original).map(date =>
              <View key={date} style={centered}>
                {option(dateLabel(date), false, () => { editLate(date); setLateExpanded(true); }, lateDirty)}
                <ModalCloseButton label={`Remove late period reported ${dateLabel(date)}`} disabled={busy}
                  onPress={() => setRemovedLateDays(previous => [...previous, date])} />
              </View>)}
            {!reportMode && lateDraft.selected && !lateExpanded && <Text style={[g.body, { fontStyle: "italic" }]}>
              {dateLabel(lateDraft.day)}{lateDraft.expected ? " · Expected " + dateLabel(lateDraft.expected) : ""}
              {lateStart?.day ? " · Last menstrual start " + dateLabel(lateStart.day) : ""}
            </Text>}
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
              width: 22, height: 22, alignItems: "center", justifyContent: "center" }}><SymbolView name={{ ios: "plus", android: "add", web: "add" }} size={16} tintColor={theme.colors.text} /></View>
            <Text style={g.body}>Add Test</Text>
          </Pressable>
          {testDraft && testDraft.index === undefined && testForm}
          {editingReport && <View style={{ gap: 2 }}>{[...visibleTests].sort((a, b) => b.test.day.localeCompare(a.test.day) || b.position - a.position)
            .map(({ test, position }) => testDraft?.index === position ? <View key={position}>{testForm}</View> :
              <View key={position} style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <Pressable accessibilityRole="button" disabled={busy || !!testDraft} onPress={() => chooseTest(position)}
                  style={[g.outlineButton, { flex: 1, flexDirection: "row", alignItems: "center", gap: 8 }]}>
                  <PregnancyTestIcon size={28} />
                  <Text style={[g.body, { flex: 1 }]}>{dateLabel(test.day)} · {testResultLabels[test.result]}{test.type ? ` · ${pregnancyTestTypes[test.type]}` : ""}</Text>
                </Pressable>
                {!testDraft && pencil("Edit pregnancy test", () => chooseTest(position))}
                {trash("Remove pregnancy test", () => setStagedTests(allTests.filter((_, i) => i !== position)), !!testDraft)}
              </View>)}</View>}
          {selectedStatus !== undefined && <ActionButton variant="quiet"
            onPress={() => { setSelectedStatus(undefined); setStatus(undefined); setStatusDay(day); }}>Cancel status edit</ActionButton>}
          {status === "notPregnant" && selectedStatus === undefined && (needsResume || confirmed) && <View style={centered}>
            {option("Wait until I log my next cycle", !resumeLastCycle, () => setResumeLastCycle(false))}
            {option("Resume from my last cycle", resumeLastCycle, () => setResumeLastCycle(true))}
          </View>}

        </>}
        {((!editingReport || closed) && (visibleLateDays.some(date => !reportMode || date === day) || visibleTests.length > 0 || statusEvents.length > 0)) && (
          <View style={[g.card, { borderRadius: theme.radius.sm, gap: 2 }]}>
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
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}>
                  {kind === "test" && <PregnancyTestIcon size={26} />}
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
                      <Text style={[g.body, { flex: 1 }]}>{label}</Text><Text style={{ color: theme.colors.text }}>{value ? dateLabel(value) : <Text style={{ fontStyle: "italic" }}>— Undefined</Text>}</Text>
                    </View>)}
                  {expandedDetails === eventIndex && !reportMode && confirmed && !closed &&
                    pencil("Edit pregnancy details", () => setStage("details"))}
                </>}
              </View>)}
          </View>
        )}
        {stage === "home" && !reportMode && (confirmed || postpartum) && (!existing?.reportKey || existing.reportKey === key) &&
          <ActionButton disabled={busy} style={{ alignSelf: "flex-end", marginTop: theme.spacing.md, minHeight: 54 }}
            leading={<SymbolView name={{ ios: "heart.text.square", android: "favorite_border", web: "favorite_border" }}
              size={26} tintColor={theme.colors.rose} />} onPress={() => setStage("details")}>
            <Text style={[g.body, { fontWeight: "600" }]}>{postpartum ? "Postpartum details" : "Pregnancy outcomes"}</Text>
          </ActionButton>}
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
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <ActionButton variant="quiet" disabled={editingDetails} onPress={() => setExpandedDetails(expandedDetails === index ? undefined : index)}>
                  {expandedDetails === index ? "Hide details" : "View details"}
                </ActionButton>
                {confirmed && (!existing?.reportKey || existing.reportKey === key) && !editingDetails &&
                  pencil("Edit pregnancy dates", () => beginDetailsEdit(index))}
              </View>
              {expandedDetails === index && (editingDetails ? <>
                {detailsFields}
                <View style={[g.tagRow, { justifyContent: "flex-end" }]}>
                  <ActionButton onPress={() => setEditingDetails(false)}>Cancel</ActionButton>
                  <ActionButton variant="primary" onPress={() => saveDetails(true)}>Save changes</ActionButton>
                </View>
              </> : <>
                {detailRows(event.day, index).map(({ label, date: value }) => <View key={label}
                  style={{ flexDirection: "row", justifyContent: "space-between", gap: 8, paddingVertical: 4 }}>
                  <Text style={g.body}>{label}</Text><Text style={g.caption}>{value ? dateLabel(value) : <Text style={{ fontStyle: "italic" }}>— Undefined</Text>}</Text>
                </View>)}
              </>)}
            </>}
          </View>)}
        {closed && !reportMode && <>
          {!savedReport?.calendarArchived && <ActionButton style={{ opacity: canReopenPregnancy(onboarding, key) ? 1 : 0.5 }}
            onPress={() => {
              if (!canReopenPregnancy(onboarding, key)) { setBlockedReopen(true); return; }
              void run(s => applyPregnancyEdit(s, { key, today, reopen: true, removedLateDays: [], resumeLastCycle: false }));
            }}>Reopen report</ActionButton>}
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
          <View style={g.tagRow}>{button("Baby was born", () => { captureOutcomeTarget(); setOutcome("postpartum"); setOutcomeDay(today); setStage("outcome"); })}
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
