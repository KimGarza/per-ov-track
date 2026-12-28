import { DropMarker, FlowerMarker } from "./CycleMarkers";
import { CheckInCycleFields, useCheckInCycleFields, type CheckInRecord } from "./CheckInCycleFields";
import { CheckInWellbeingFields } from "./CheckInWellbeingFields";
import { pregnancyEndTarget } from "@/utils/menstrualPregnancySave";
import { DayPregnancySummary, dayPregnancySummary } from "./DayPregnancySummary";
import { DecisionDialog } from "./DecisionDialog";
import { PregnancyMenu } from "./PregnancyMenu";
import { menstrualPregnancyConfirmation } from "@/utils/cycleAnchors";
import { applyPregnancyEdit, type PregnancyEdit } from "@/utils/pregnancyEdits";
import { addPredictionExclusion } from "@/utils/predictionActions";
import { cycleContext } from "@/utils/cycleModel";
import { userError } from "@/src/services/diagnostics";
import { DraftReview } from "./DraftReview";
import { useRecordDraft } from "@/hooks/useRecordDraft";
import { DraftResetError } from "@/src/services/sync/engine";
import { useToday } from "./useToday";
import { useState, useEffect, useRef } from "react";
import { View } from "react-native";
import { Text } from "@/components/Themed";
import { holidayFor } from "@/utils/faith";
import {
  daysBetween,
  parseDate,
  type CycleKind,
  type JournalEntry,
} from "@/utils/cycle";
import { EntryTone, useAppTheme } from "./ThemeProvider";
import { useCycleData } from "./CycleDataProvider";
import { EditSheet } from "./EditSheet";
import { ActionButton } from "./ActionButton";

function DayEditorForm({
  day,
  initialField,
  onClose,
  predictedKind,
  onOpenPregnancyTracker,
}: {
  day: string;
  initialField?: keyof JournalEntry;
  onOpenPregnancyTracker?: () => void;
  onClose: () => void;
  predictedKind?: CycleKind;
  predictionWindow?: { from: string; through: string };
}) {
  const { theme, styles: g } = useAppTheme();
  const { data, saveDay, ready, onboarding, pregnancyConflict, reviewPregnancyConflict } = useCycleData();
  const today = useToday();
  const past = day < today;
  const hasSavedCheckIn = !!(data.journal[day] || data.days[day] || data.observations?.[day]);
  const future = day > today;
  const [editing, setEditing] = useState(!future && (!past || !hasSavedCheckIn && daysBetween(day, today) <= 7));
  const wasFuture = useRef(future);
  useEffect(() => {
    if (wasFuture.current && !future) setEditing(true);
    wasFuture.current = future;
  }, [future]);
  const record: CheckInRecord = {
    entry: data.journal[day] ?? { mood: "", symptoms: "", notes: "" },
    kind: data.days[day] ?? (future ? (predictedKind ?? null) : null),
    confirmed: !data.pendingDays?.[day],
    observation: data.observations?.[day],
  };
  const nearbyStart = [
    ...cycleContext(data, onboarding, today).starts,
    ...(onboarding.lastPeriodStart ? [onboarding.lastPeriodStart] : []),
  ]
    .filter((d) => d !== day && Math.abs(daysBetween(d, day)) <= 20)
    .sort(
      (a, b) => Math.abs(daysBetween(a, day)) - Math.abs(daysBetween(b, day)),
    )[0];
  const draft = useRecordDraft("check-in:" + day, record, ready);
  const { entry, kind, confirmed, observation } = draft.value;
  const cycleFields = useCheckInCycleFields({ draft, record, day, data, onboarding, nearbyStart });
  const { needsAnchorChoice, needsStartChoice } = cycleFields;
  const setEntry = (
    value: JournalEntry | ((previous: JournalEntry) => JournalEntry),
  ) =>
    draft.setValue((p) => ({
      ...p,
      entry: typeof value === "function" ? value(p.entry) : value,
    }));
  const [moreSymptoms, setMoreSymptoms] = useState(false);
  const [customMood, setCustomMood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const dismiss = () => {
    if (draft.dirty) setConfirmDiscard(true);
    else onClose();
  };
  const [pregnancyOpen, setPregnancyOpen] = useState(false);
  const [pregnancyDetails, setPregnancyDetails] = useState(false);
  const pregnancyEdits = draft.value.pregnancyEdits ?? [];
  const applyPregnancyDraft = (settings: typeof onboarding) => {
    if (!pregnancyEdits.length && !draft.value.removePrediction) return {};
    const patch = pregnancyEdits.reduce<Partial<typeof onboarding>>((patch, edit) =>
      ({ ...patch, ...applyPregnancyEdit({ ...settings, ...patch }, edit) }), {});
    if (draft.value.removePrediction && predictedKind) patch.predictionExclusions =
      addPredictionExclusion(settings, { from: day, through: day, kind: predictedKind });
    return patch;
  };
  let pregnancyPreview = onboarding;
  let pregnancyDraftConflict = false;
  try { pregnancyPreview = { ...onboarding, ...applyPregnancyDraft(onboarding) }; }
  catch { pregnancyDraftConflict = true; }
  const [pregnancyConsent, setPregnancyConsent] = useState<string>();
  const cancel = () => {
    void draft
      .reset()
      .catch(() => setError("Your draft could not be discarded."));
    setEditing(false);
    setError(null);
    setMoreSymptoms(false);
    setCustomMood(false);
  };
  const afterSave = () => {
    if (past) { setEditing(false); setSaved(true); }
    else onClose();
  };
  const save = async (consent?: string) => {
    if (busy || !ready || !editing || future || needsStartChoice || needsAnchorChoice) return;
    if (pregnancyDraftConflict) { setError("The pregnancy data changed. Cancel this draft and reopen the check-in to edit the latest data."); return; }
    const confirmPregnancy = !menstrualPregnancyConfirmation(onboarding, today) &&
      !!menstrualPregnancyConfirmation(pregnancyPreview, today);
    if (confirmPregnancy && kind === "menstrual" && confirmed &&
        observation?.kind === "menstrual" && observation.bleedingType !== "spotting" && observation.flow !== "spotting") {
      setError("Choose either a period or a confirmed pregnancy for this check-in.");
      return;
    }
    const target = pregnancyEndTarget(pregnancyPreview, data, [day], kind, observation, confirmed);
    if (target && consent !== target.consent) { setPregnancyConsent(target.consent); return; }
    setPregnancyConsent(undefined);
    setBusy(true);
    setError(null);
    try {
      await saveDay(
        day,
        kind,
        {
          mood: entry.mood.trim(),
          symptoms: entry.symptoms.trim(),
          notes: entry.notes.trim(),
        },
        confirmed,
        kind === "menstrual"
          ? { ...(observation?.kind === "menstrual" ? observation : {}), kind, flow: observation?.kind === "menstrual" ? observation.flow : undefined }
          : observation,
        draft.value.replacesStart,
        draft.commitGuard(),
        draft.value.earlierBleeding,
        consent,
        applyPregnancyDraft,
      );
      draft.markSaved();
      afterSave();
    } catch (e) {
      setError(
        userError(
          e,
          e instanceof DraftResetError ? e.message : "Could not save your check-in. Your changes are still here; please try again.",
        ),
      );
    } finally {
      setBusy(false);
    }
  };
  const pregnancy = dayPregnancySummary(pregnancyPreview, day);
  const { pregnancyReport, hasDatedPregnancyContent, hasPregnancyContent } = pregnancy;
  const hasRecord = hasPregnancyContent || !!data.journal[day] || !!data.days[day] || !!data.observations?.[day];
  const pregnancySummary = hasPregnancyContent && <DayPregnancySummary summary={pregnancy} />;
  if (future)
    return (
      <EditSheet
        dateHeader
        title={parseDate(day).toLocaleDateString("en-US", {
          month: "long",
          day: "numeric",
          year: "numeric",
        })}
        onClose={onClose}
      >
        <View style={[g.card, g.stack, { alignItems: "center" }]}>
          {predictedKind === "menstrual" ? <DropMarker color={theme.colors.predictedPeriod} outline={theme.colors.predictedPeriodOutline} outlineWidth={theme.calendar.predictedPeriodOutlineWidth} size={36} /> : <FlowerMarker color={theme.colors.calendarFertile} size={36} />}
          <Text style={g.body}>{predictedKind === "menstrual" ? "Estimated period day" : predictedKind === "ovulation" ? "Estimated ovulation day" : "No cycle forecast for this day."}</Text>
          <Text style={g.caption}>You can log this day when it arrives.</Text>
          {pregnancySummary}

        </View>
      </EditSheet>
    );
  const disabled = busy || !draft.ready || !editing || future;
  const footer = future ? null : editing ? (
    <View style={[g.row, { alignItems: "center" }]}>
      {past && (
        <ActionButton disabled={busy} onPress={cancel}>
          Cancel
        </ActionButton>
      )}
      <ActionButton
        variant="primary"
        disabled={busy || !ready || needsStartChoice || needsAnchorChoice}
        style={{ flex: 1 }}
        onPress={() => {
          void save();
        }}
      >
        {busy ? "Saving…" : hasSavedCheckIn ? "✓ Save changes" : "✓ Save check-in"}
      </ActionButton>
    </View>
  ) : null;
  const stagePregnancy = (edit: PregnancyEdit) => draft.setValue(previous => ({
    ...previous, pregnancyEdits: [...(previous.pregnancyEdits ?? []), edit],
  }));
  if (pregnancyDetails) return <PregnancyMenu day={day} showDetails reportMode preview={pregnancyPreview}
    onClose={() => setPregnancyDetails(false)}
    onApply={edit => { stagePregnancy(edit); setPregnancyDetails(false); }} />;
  if (pregnancyOpen) return <PregnancyMenu day={day} reportMode preview={pregnancyPreview} onOpenTracker={onOpenPregnancyTracker} onClose={() => setPregnancyOpen(false)}
    onApply={edit => {
      stagePregnancy(edit);
      setPregnancyOpen(false);
      if (edit.status === "pregnant" && (edit.replacement || !menstrualPregnancyConfirmation(pregnancyPreview, today))) setPregnancyDetails(true);
    }} />;
  return (
    <EditSheet
      dateHeader
      eyebrow={
        past
          ? `Past day · ${editing ? "editing" : "viewing"}`
          : future
            ? "Future day · read only"
            : "Daily check-in"
      }
      title={parseDate(day).toLocaleDateString("en-US", {
        month: "long",
        day: "numeric",
        year: "numeric",
      })}
      onClose={dismiss}
      busy={busy}
      footer={footer}
    >
      <View style={g.stack}>
        {past && !editing && <ActionButton style={{ alignSelf: "stretch" }} onPress={() => {
          setEditing(true);
          setSaved(false);
        }}>✎ Edit</ActionButton>}
        {pregnancyConflict && <View style={g.stack}>
          <Text accessibilityRole="alert" style={g.errorText}>A pregnancy edit from this device conflicts with a synced report.</Text>
          <ActionButton onPress={() => void reviewPregnancyConflict().then(onClose).catch(() => setError("Could not load the synced report."))}>Review synced report</ActionButton>
        </View>}
        <DraftReview draft={draft}>
          <Text style={g.body}>
            {record.kind === "menstrual"
              ? "Recorded bleeding"
              : record.kind === "ovulation"
                ? "Reported ovulation"
                : record.observation?.kind === "other" ? "Other observations recorded" : "No cycle marking"}{" "}
            · {record.entry.mood} · {record.entry.symptoms}
          </Text>
          <Text style={g.body}>{record.entry.notes || "No saved notes"}</Text>
        </DraftReview>
        {past && (
          <Text style={g.caption}>
            {editing
              ? "Editing a past day. Save changes when you are ready."
              : "This day is in the past. Choose Edit to make changes."}
          </Text>
        )}
        {future && (
          <Text accessibilityRole="alert" style={g.body}>
            You cannot add a check-in for a future day. Any highlighted cycle
            item is an estimate, not a recorded event.
          </Text>
        )}
        {past && !hasRecord && (
          <Text style={g.caption}>No check-in saved for this day yet.</Text>
        )}
        {holidayFor(day) && (
          <Text style={g.caption}>✝ {holidayFor(day)!.name}</Text>
        )}
        {predictedKind && !data.days[day] && (
          <Text style={g.caption}>
            Estimated {predictedKind === "menstrual" ? "period" : "ovulation"}{" "}
            date · not a confirmed record.
          </Text>
        )}
        {predictedKind && !data.days[day] && !data.observations?.[day] && editing && <View style={g.tagRow}>
          <ActionButton disabled={disabled} onPress={() => { draft.setValue(p => ({ ...p, kind: predictedKind, confirmed: true, observation: predictedKind === "menstrual" ? { kind: "menstrual", bleedingType: "period" } : { kind: "ovulation" } })); }}>Confirm predicted day</ActionButton>
          <ActionButton disabled={disabled} onPress={() => draft.setValue(previous => ({ ...previous, removePrediction: !previous.removePrediction }))}>
            {draft.value.removePrediction ? "Keep prediction" : "Remove prediction"}
          </ActionButton>
        </View>}
        <CheckInCycleFields fields={cycleFields} day={day} past={past} future={future} disabled={disabled}
          pregnancyReport={!!pregnancyReport} pregnancySummary={pregnancySummary}
          hasDatedPregnancyContent={hasDatedPregnancyContent} openPregnancy={() => setPregnancyOpen(true)} />
        {confirmDiscard && <DecisionDialog title="Discard unsaved changes?"
          message="Changes to this check-in have not been saved."
          confirmLabel="Discard changes" busy={busy}
          onCancel={() => setConfirmDiscard(false)} onConfirm={() => {
            setBusy(true);
            void draft.reset().then(onClose).catch(() => {
              setError("Your draft could not be discarded.");
              setConfirmDiscard(false);
              setBusy(false);
            });
          }} />}
        {pregnancyConsent && <DecisionDialog title="End pregnancy tracking?"
          message="Saving this as a menstrual period will end pregnancy tracking. If this is irregular bleeding, cancel and change the entry."
          confirmLabel="Save period and end tracking" busy={busy}
          onCancel={() => setPregnancyConsent(undefined)} onConfirm={() => void save(pregnancyConsent)} />}
        <CheckInWellbeingFields entry={entry} setEntry={setEntry} disabled={disabled} editing={editing}
          past={past} initialField={initialField} moreSymptoms={moreSymptoms} setMoreSymptoms={setMoreSymptoms}
          customMood={customMood} setCustomMood={setCustomMood} />
        {editing && draft.pendingCommit() && !saved && <Text style={g.caption}>Draft · Save check-in to log these changes.</Text>}
        {saved && (
          <Text accessibilityLiveRegion="polite" style={g.caption}>
            Changes saved.
          </Text>
        )}
        {!!draft.error && (
          <Text accessibilityRole="alert" style={g.errorText}>
            {draft.error}
          </Text>
        )}
        {error && (
          <Text
            accessibilityRole="alert"
            style={g.errorText}
          >
            {error}
          </Text>
        )}
      </View>
    </EditSheet>
  );
}

export function DayEditor(props: {
  day: string;
  initialField?: keyof JournalEntry;
  onOpenPregnancyTracker?: () => void;
  onClose: () => void;
  predictedKind?: CycleKind;
  predictionWindow?: { from: string; through: string };
}) {
  const today = useToday();
  const { ready } = useCycleData();
  if (!ready)
    return (
      <EditSheet title="Loading your check-in…" onClose={props.onClose}>
        <Text>Your saved entry is loading.</Text>
      </EditSheet>
    );
  return (
    <EntryTone
      tone={
        props.day < today
          ? "past"
          : props.day > today
            ? "future"
            : null
      }
    >
      <DayEditorForm {...props} />
    </EntryTone>
  );
}
