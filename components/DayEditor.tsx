import { PregnancyIcon, PregnancyTestIcon } from "./PregnancyIcons";
import { DecisionDialog } from "./DecisionDialog";
import { ThemedInput } from "./ThemedInput";
import { PregnancyMenu } from "./PregnancyMenu";
import { pregnancyReportForDay, pregnancyTestTypes } from "@/utils/onboarding";
import { isAtypicalEntry, menstrualPregnancyConfirmation } from "@/utils/cycleAnchors";
import { applyPregnancyEdit, pregnancyStatusForDay, type PregnancyEdit } from "@/utils/pregnancyEdits";
import { addPredictionExclusion } from "@/utils/predictionActions";
import { PeriodTiming } from "./PeriodTiming";
import { bleedingColor, DropMarker, FlowerMarker } from "./CycleMarkers";
import { recentCycleDay, cycleContext } from "@/utils/cycleModel";
import { userError } from "@/src/services/diagnostics";
import { DraftReview } from "./DraftReview";
import { useRecordDraft } from "@/hooks/useRecordDraft";
import { DraftResetError } from "@/src/services/sync/engine";
import { useToday } from "./useToday";
import { CycleOptions } from "./CycleOptions";
import { useState, useEffect, useRef } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { Text } from "@/components/Themed";
import { holidayFor } from "@/utils/faith";
import {
  daysBetween,
  addDays,
  dischargeObservations,
  bleedingAmounts,
  otherSymptoms,
  parseDate,
  type PeriodFlow,
  type CervicalMucus,
  type CycleKind,
  type JournalEntry,
  type CycleObservation,
} from "@/utils/cycle";
import {
  hasSymptom,
  moodOptions,
  symptomOptions,
  toggleSymptom,
} from "@/utils/checkIn";
import { EntryTone, useAppTheme } from "./ThemeProvider";
import { useCycleData } from "./CycleDataProvider";
import { EditSheet } from "./EditSheet";
import { ActionButton } from "./ActionButton";
import { FlowerMood, FormSectionHeading } from "./EntryControls";

function DayEditorForm({
  day,
  initialField,
  onClose,
  predictedKind,
  predictionWindow,
  onOpenPregnancyTracker,
}: {
  day: string;
  initialField?: keyof JournalEntry;
  onOpenPregnancyTracker?: () => void;
  onClose: () => void;
  predictedKind?: CycleKind;
  predictionWindow?: { from: string; through: string };
}) {
  const { theme, styles: g, name } = useAppTheme();
  const { data, saveDay, ready, onboarding } = useCycleData();
  const today = useToday();
  const past = day < today && !recentCycleDay(data, onboarding, day, today);
  const future = day > today;
  const [editing, setEditing] = useState(!past && !future);
  const wasFuture = useRef(future);
  useEffect(() => {
    if (wasFuture.current && !future) setEditing(true);
    wasFuture.current = future;
  }, [future]);
  const record: {
    entry: JournalEntry;
    kind: CycleKind | null;
    confirmed: boolean;
    observation: CycleObservation | undefined;
    replacesStart?: string;
    keepSeparateStart?: boolean;
    earlierBleeding?: string;
    earlierBleedingReviewed?: boolean;
    pregnancyEdits?: PregnancyEdit[];
    removePrediction?: boolean;
  } = {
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
  const { bleeding, discharge } = otherSymptoms(observation);
  const updateOther = (patch: Partial<ReturnType<typeof otherSymptoms>>) =>
    draft.setValue((previous) => {
      const next = { ...otherSymptoms(previous.observation), ...patch };
      return {
        ...previous,
        observation: next.bleeding || next.discharge ? { kind: "other", ...next } : undefined,
        replacesStart: undefined,
      };
    });
  const flow = observation?.kind === "menstrual" ? observation.flow ?? "normal" : "normal";
  const mucus =
    observation?.kind === "ovulation" ? observation.mucus : undefined;
  const setEntry = (
    value: JournalEntry | ((previous: JournalEntry) => JournalEntry),
  ) =>
    draft.setValue((p) => ({
      ...p,
      entry: typeof value === "function" ? value(p.entry) : value,
    }));
  const setKind = (value: CycleKind | null) =>
    draft.setValue((p) => ({
      ...p,
      kind: value,
      replacesStart: value === p.kind ? p.replacesStart : undefined,
      keepSeparateStart: value === p.kind ? p.keepSeparateStart : undefined,
      earlierBleeding: value === p.kind ? p.earlierBleeding : undefined,
      earlierBleedingReviewed: value === p.kind ? p.earlierBleedingReviewed : undefined,
      observation:
        value === p.kind
          ? p.observation
          : value
            ? value === "menstrual" ? { kind: "menstrual", bleedingType: "period", flow: "normal" } : { kind: "ovulation" }
            : undefined,
    }));
  const setConfirmed = (value: boolean | ((v: boolean) => boolean)) =>
    draft.setValue((p) => ({
      ...p,
      confirmed: typeof value === "function" ? value(p.confirmed) : value,
    }));
  const setFlow = (flow: PeriodFlow) =>
    draft.setValue((p) => ({
      ...p,
      observation: {
        ...(p.observation?.kind === "menstrual" ? p.observation : {}),
        kind: "menstrual",
        flow,
        anchorDecision: undefined,
        bleedingType: flow === "spotting" ? "spotting" : "period",
      },
    }));
  const setMucus = (mucus: CervicalMucus | undefined) =>
    draft.setValue((p) => ({
      ...p,
      observation: { ...(p.observation?.kind === "ovulation" ? p.observation : {}), kind: "ovulation", mucus },
    }));
  const setObservation = (
    patch: Partial<Extract<CycleObservation, { kind: "menstrual" }>>,
  ) =>
    draft.setValue((p) => ({
      ...p,
      observation: {
        ...(p.observation?.kind === "menstrual" ? p.observation : {}),
        kind: "menstrual",
        ...patch,
      },
    }));
  const togglePeriodBoundary = (value: "start" | "end") =>
    draft.setValue((p) => {
      if (p.observation?.kind !== "menstrual") return p;
      const first = p.observation.periodPosition === "start";
      const last = p.observation.periodPosition === "end" || !!p.observation.periodEnd;
      const nextFirst = value === "start" ? !first : first;
      const nextLast = value === "end" ? !last : last;
      const periodPosition = nextFirst ? "start" : nextLast ? "end" : undefined;
      const previousStart = p.observation.periodStart === day ? undefined : p.observation.periodStart;
      const inferredStart = nearbyStart && nearbyStart <= day ? nearbyStart : undefined;
      const periodStart = nextFirst ? day : nextLast ? previousStart ?? inferredStart : undefined;
      return {
        ...p,
        replacesStart: undefined,
        keepSeparateStart: undefined,
        observation: { ...p.observation, periodPosition, periodStart, periodEnd: nextLast || undefined, anchorDecision: undefined },
      };
    });
  const [moreSymptoms, setMoreSymptoms] = useState(false);
  const [customMood, setCustomMood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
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
  let pregnancyConflict = false;
  try { pregnancyPreview = { ...onboarding, ...applyPregnancyDraft(onboarding) }; }
  catch { pregnancyConflict = true; }
  const [pregnancyConsent, setPregnancyConsent] = useState<string>();
  const suspicious = kind && (record.kind !== kind || (record.observation?.kind === "menstrual" && observation?.kind === "menstrual" && record.observation.flow !== observation.flow)) ? isAtypicalEntry(data, onboarding, day, kind) : undefined;
  const needsAnchorChoice = !!suspicious && !!kind && (observation?.kind !== "menstrual" || observation.periodPosition !== "start") &&
    (observation?.kind !== "menstrual" && observation?.kind !== "ovulation" || !observation.anchorDecision);
  const confirmKind = (decision: "confirmed" | "uncertain") => draft.setValue(p => ({
    ...p, observation: p.observation?.kind === "menstrual" || p.observation?.kind === "ovulation" ? { ...p.observation, anchorDecision: decision } : p.observation,
  }));
  const irregular = () => draft.setValue(p => ({ ...p, kind: null, confirmed: true, replacesStart: undefined,
    observation: p.observation?.kind === "menstrual" ? { kind: "other", bleeding: ({spotting:1,light:2,normal:3,heavy:4} as const)[p.observation.flow ?? "normal"] }
      : { kind: "other", discharge: p.observation?.kind === "ovulation" && p.observation.mucus && p.observation.mucus !== "dry" ? `${p.observation.mucus} discharge` : "discharge" },
  }));
  const cancel = () => {
    void draft
      .reset()
      .catch(() => setError("Your draft could not be discarded."));
    setEditing(false);
    setError(null);
    setMoreSymptoms(false);
    setCustomMood(false);
  };
  const earlierBleeding = kind === "menstrual" && record.kind !== "menstrual"
    ? [addDays(day, -1), addDays(day, -2), addDays(day, -3)].find(d => !!otherSymptoms(data.observations?.[d]).bleeding && !otherSymptoms(data.observations?.[d]).discharge && !data.days[d])
    : undefined;
  const needsStartChoice =
    !!nearbyStart && observation?.kind === "menstrual" && observation.periodPosition === "start" &&
    !(record.observation?.kind === "menstrual" && record.observation.periodPosition === "start") &&
    !draft.value.keepSeparateStart && draft.value.replacesStart !== nearbyStart;

  const chooseStart = (choice: "keep" | "move" | "separate") => {
    if (!nearbyStart) return;
    draft.setValue(previous => {
      if (previous.observation?.kind !== "menstrual") return previous;
      return {
        ...previous,
        replacesStart: choice === "move" ? nearbyStart : undefined,
        keepSeparateStart: choice === "separate",
        observation: choice === "separate" || choice === "move" ? { ...previous.observation, anchorDecision: "confirmed" } : choice === "keep"
          ? { ...previous.observation, periodPosition: "ongoing", periodStart: nearbyStart <= day ? nearbyStart : undefined }
          : previous.observation,
      };
    });
  };

  const afterSave = () => {
    if (past) { setEditing(false); setSaved(true); }
    else onClose();
  };
  const save = async (consent?: string) => {
    if (busy || !ready || !editing || future || needsStartChoice || needsAnchorChoice) return;
    if (pregnancyConflict) { setError("The pregnancy data changed. Cancel this draft and reopen the check-in to edit the latest data."); return; }
    const confirmPregnancy = !menstrualPregnancyConfirmation(onboarding, today) &&
      !!menstrualPregnancyConfirmation(pregnancyPreview, today);
    if (confirmPregnancy && kind === "menstrual" && confirmed &&
        observation?.kind === "menstrual" && observation.bleedingType !== "spotting" && observation.flow !== "spotting") {
      setError("Choose either a period or a confirmed pregnancy for this check-in.");
      return;
    }
    const required = kind === "menstrual" && confirmed && observation?.kind === "menstrual" &&
      observation.bleedingType !== "spotting" && observation.flow !== "spotting" && (record.kind !== "menstrual" || data.pendingDays?.[day])
      ? menstrualPregnancyConfirmation(pregnancyPreview, day) : undefined;
    if (required && consent !== required) { setPregnancyConsent(required); return; }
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
  const pregnancyReport = pregnancyReportForDay(pregnancyPreview, day);
  const lateRecorded = !!pregnancyReport?.lateDays?.includes(day);
  const pregnancyStatus = pregnancyStatusForDay(pregnancyPreview, day);
  const expectedPeriod = pregnancyReport?.expectedPeriodsByDay?.[day] ?? pregnancyReport?.expectedPeriod;
  const lastMenstrualStart = pregnancyReport?.lastMenstrualStartsByDay?.[day];
  const tests = pregnancyReport?.tests ?? [];
  const hasPregnancyContent = lateRecorded || !!pregnancyStatus || tests.length > 0;
  const hasRecord = hasPregnancyContent || !!data.journal[day] || !!data.days[day] || !!data.observations?.[day];
  const formattedDay = (value: string) => parseDate(value).toLocaleDateString();
  const pregnancyRow = (parts: string[], icon?: React.ReactNode) =>
    <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", alignItems: "center", columnGap: 15, rowGap: 3 }}>
      {icon}{parts.filter(Boolean).map((part, index) => <Text key={index} style={[g.tagText, { textAlign: "center" }]}>{part}</Text>)}
    </View>;
  const dateDetails = pregnancyStatus?.details;
  const statusText = pregnancyStatus && {
    pregnant: "Pregnancy status: Pregnant", unsure: "Pregnancy status: Uncertain", notPregnant: "Pregnancy status: Not pregnant",
    ended: "Pregnancy loss recorded", birth: "Birth recorded",
  }[pregnancyStatus.event.status];
  const pregnancySummary = hasPregnancyContent && <View style={{ gap: 7 }}>
    <FormSectionHeading title="Possible pregnancy / Missed period" />
    {lateRecorded && <Text style={[g.tagText, { textAlign: "center" }]}>
      <Text style={{ fontSize: 16 }}>I’m late</Text>
      {expectedPeriod ? " · Missed on " + formattedDay(expectedPeriod) : ""}
      {lastMenstrualStart ? " · Last menstrual start " + formattedDay(lastMenstrualStart.day) : ""}
    </Text>}
    {statusText && pregnancyRow([statusText, dateDetails?.lastPeriod ? "Last menstrual start " + formattedDay(dateDetails.lastPeriod) : "",
      dateDetails?.conception ? "Conception " + formattedDay(dateDetails.conception) : "",
      dateDetails?.dueDate ? "Estimated delivery " + formattedDay(dateDetails.dueDate) : "",
    ], pregnancyStatus?.event.status === "pregnant" ? <PregnancyIcon color={theme.colors.text} size={20} /> : undefined)}
    {tests.map((test, index) => <View key={index}
      style={{ flexDirection: "row", alignItems: "center", justifyContent: "flex-start", gap: 8 }}>
      <PregnancyTestIcon size={21} />
      <Text style={[g.tagText, { width: 142, maxWidth: "56%" }]}>
        {test.result === "positive" ? "Positive test" : test.result === "negative" ? "Negative test" : "Unclear / invalid test"}
      </Text>
      {!!test.type && <Text style={[g.tagText, { flexShrink: 1 }]}>{pregnancyTestTypes[test.type]}</Text>}
    </View>)}
  </View>;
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
        {busy ? "Saving…" : past ? "✓ Save changes" : "✓ Save check-in"}
      </ActionButton>
    </View>
  ) : (
    <ActionButton
      style={{ alignSelf: "stretch" }}
      onPress={() => {
        setEditing(true);
        setSaved(false);
      }}
    >
      ✎ Edit
    </ActionButton>
  );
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
      if (edit.status === "pregnant" && !menstrualPregnancyConfirmation(pregnancyPreview, today)) setPregnancyDetails(true);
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
      onClose={onClose}
      busy={busy}
      footer={footer}
    >
      <View style={g.stack}>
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
        {predictionWindow && !data.days[day] && (
          <Text style={g.caption}>
            Approximate{" "}
            {predictedKind === "menstrual" ? "period-start" : "ovulation"}{" "}
            window: {predictionWindow.from} – {predictionWindow.through}. Timing
            may vary; this is not a measured event.
          </Text>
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
        <View style={g.formSection}>
          <FormSectionHeading
            title={
              past || future ? "Your cycle on this day" : "Your cycle today"
            }
          />
          <View style={[g.row, { flexWrap: "wrap" }]}>
            {(
              [
                {
                  value: "menstrual",
                  label: "Menstrual",
                  symbol: {
                    ios: "drop",
                    android: "water_drop",
                    web: "water_drop",
                  },
                },
                {
                  value: "ovulation",
                  label: "Ovulation",
                  symbol: { ios: "sun.max", android: "sunny", web: "sunny" },
                },
                {
                  value: null,
                  label: "Neither",
                  symbol: { ios: "leaf", android: "eco", web: "eco" },
                },
              ] as const
            ).map((option) => (
              <Pressable
                key={option.label}
                accessibilityRole="button"
                accessibilityLabel={option.label}
                accessibilityState={{
                  selected: kind === option.value,
                  disabled,
                }}
                disabled={disabled}
                onPress={() => {
                  setKind(option.value);
                  setConfirmed(true);
                }}
                style={[
                  g.choiceTile,
                  kind === option.value && g.choiceTileSelected,
                  future && g.disabled,
                ]}
              >
                {option.value === "ovulation" ? <FlowerMarker color={kind === option.value ? theme.colors.primaryActionText : theme.colors.calendarFertile} size={32} /> : <SymbolView
                  name={option.symbol}
                  size={32}
                  tintColor={
                    kind === option.value
                      ? theme.colors.primaryActionText
                      : theme.colors.text
                  }
                />}
                <Text
                  style={[
                    g.choiceTileLabel,
                    kind === option.value && { color: theme.colors.primaryActionText },
                  ]}
                >
                  {option.label}
                </Text>
              </Pressable>
            ))}
          </View>
          {!!kind && !!pregnancyReport && <ActionButton disabled={disabled} onPress={() => setPregnancyOpen(true)}>
            View pregnancy entries
          </ActionButton>}
          {!!kind && pregnancySummary}
          {!kind && (
            <View style={g.stack}>
              <View style={g.tagRow}>
                <Pressable accessibilityRole="button" accessibilityState={{ selected: !!bleeding }} disabled={disabled} style={[g.borderlessChoice, g.choiceHighlight, { flex: 1 }, !!bleeding && g.filledSelection]} onPress={() => updateOther({ bleeding: bleeding ? undefined : 1 })}>
                  <Text style={g.tagText}>{bleeding ? "✓  " : ""}Bleeding</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityState={{ selected: !!discharge }} disabled={disabled} style={[g.borderlessChoice, g.choiceHighlight, { flex: 1 }, !!discharge && g.filledSelection]} onPress={() => updateOther({ discharge: discharge ? undefined : "discharge" })}>
                  <Text style={g.tagText}>{discharge ? "✓  " : ""}Discharge</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityState={{ selected: hasPregnancyContent }} disabled={disabled} style={[g.borderlessChoice, g.choiceHighlight, { flex: 1, flexDirection: "column", gap: 0 }, hasPregnancyContent && g.filledSelection]} onPress={() => setPregnancyOpen(true)}>
                  <Text style={[g.tagText, { textAlign: "center" }]}>{hasPregnancyContent ? "✓  " : ""}Missed period</Text>
                  <Text style={[g.caption, { textAlign: "center" }]}>Possible pregnancy</Text>
                </Pressable>
              </View>
              {pregnancySummary}
              {bleeding && (
                <View style={g.stack}>
                  <Text style={g.label}>Bleeding amount</Text>
                  <View style={g.tagRow}>
                    {bleedingAmounts.map((amount) => (
                      <Pressable key={amount} disabled={disabled} accessibilityRole="button" accessibilityLabel={`Bleeding amount ${amount} of ${bleedingAmounts.length}`} accessibilityState={{ selected: bleeding === amount }} style={[g.borderlessChoice, { flex: 1 }]} onPress={() => updateOther({ bleeding: amount })}>
                        <View style={[g.iconHighlight, bleeding === amount && g.filledSelection]}>
                          <DropMarker color={bleedingColor(amount, theme.colors.todayPeriod)} size={24} outline={name === "grace" ? theme.colors.todayPeriod : undefined} />
                        </View>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}
              {discharge && (
                <View style={g.formSection}>
                  <Text style={g.label}>Discharge type</Text>
                  <View style={g.tagRow}>
                    {dischargeObservations.map((detail) => (
                      <Pressable key={detail} disabled={disabled} accessibilityRole="button" accessibilityLabel={detail} accessibilityState={{ selected: discharge === detail }} style={g.borderlessChoice} onPress={() => updateOther({ discharge: discharge === detail ? "discharge" : detail })}>
                        <View style={[g.choiceHighlight, discharge === detail && g.filledSelection]}>
                          <Text style={g.tagText}>{discharge === detail ? "✓  " : ""}{detail.split(" ")[0]}</Text>
                        </View>
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}
            </View>
          )}
          {kind && (
            <CycleOptions
              kind={kind}
              flow={flow}
              mucus={mucus}
              onFlow={setFlow}
              onMucus={setMucus}
              disabled={disabled}
            />
          )}
          {kind === "menstrual" && (
            <PeriodTiming day={day} observation={observation?.kind === "menstrual" ? observation : undefined}
              disabled={disabled} nearbyStart={nearbyStart} needsStartChoice={needsStartChoice}
              onToggleBoundary={togglePeriodBoundary} onChooseStart={chooseStart}
              onChooseEndStart={periodStart => setObservation({ periodStart })} />
          )}
          {earlierBleeding && !draft.value.earlierBleedingReviewed && <View style={g.formSection}>
            <Text style={g.body}>Was the bleeding on {earlierBleeding} the beginning of this period?</Text>
            <ActionButton disabled={disabled} onPress={() => draft.setValue(p => ({ ...p, earlierBleeding, earlierBleedingReviewed: true,
              observation: p.observation?.kind === "menstrual" ? { ...p.observation, periodPosition: p.observation.periodPosition === "start" ? undefined : p.observation.periodPosition, periodStart: earlierBleeding } : p.observation }))}>Yes, it was the start</ActionButton>
            <ActionButton variant="quiet" disabled={disabled} onPress={() => draft.setValue(p => ({ ...p, earlierBleedingReviewed: true }))}>No / not sure</ActionButton>
          </View>}
          {needsAnchorChoice && suspicious && <View style={g.formSection}>
            <Text style={g.body}>Are you sure this is {kind === "menstrual" ? "regular menstruation" : "ovulation"} rather than an irregular symptom?</Text>
            <Text style={g.caption}>{suspicious.episodeEnd && data.observations?.[suspicious.episodeEnd]?.kind === "menstrual" &&
              (data.observations[suspicious.episodeEnd] as Extract<CycleObservation, {kind:"menstrual"}>).periodPosition === "end"
              ? "Your last logged period ended on " + suspicious.episodeEnd
              : "Your last qualifying cycle reference was " + suspicious.day}.</Text>
            <ActionButton disabled={disabled} onPress={() => confirmKind("confirmed")}>Yes, keep this marking</ActionButton>
            <ActionButton disabled={disabled} onPress={irregular}>Irregular symptom</ActionButton>
            <ActionButton disabled={disabled} onPress={() => confirmKind("uncertain")}>I&apos;m not sure</ActionButton>
          </View>}
          {data.pendingDays?.[day] && !future && (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityLabel="Confirm cycle marking"
              accessibilityState={{ checked: confirmed }}
              disabled={disabled}
              onPress={() => setConfirmed((value) => !value)}
              style={g.tag}
            >
              <Text style={g.tagText}>
                {confirmed ? "✓" : "○"} Confirm this cycle marking
              </Text>
            </Pressable>
          )}
        </View>
        {pregnancyConsent && <DecisionDialog title="End pregnancy tracking?"
          message="Saving this as a menstrual period will end pregnancy tracking. If this is irregular bleeding, cancel and change the entry."
          confirmLabel="Save period and end tracking" busy={busy}
          onCancel={() => setPregnancyConsent(undefined)} onConfirm={() => void save(pregnancyConsent)} />}
        <View style={g.formSection}>
          <FormSectionHeading title="Symptoms" />
          <View style={g.tagRow}>
            {symptomOptions.map((symptom) => (
              <Pressable
                key={symptom}
                accessibilityRole="button"
                accessibilityState={{
                  selected: hasSymptom(entry.symptoms, symptom),
                }}
                disabled={disabled}
                onPress={() =>
                  setEntry((previous) => ({
                    ...previous,
                    symptoms: toggleSymptom(previous.symptoms, symptom),
                  }))
                }
                style={[
                  g.symptomChip,
                  hasSymptom(entry.symptoms, symptom) && g.symptomChipSelected,
                ]}
              >
                <Text style={g.tagText}>{symptom}</Text>
              </Pressable>
            ))}
            {entry.symptoms
              .split(",")
              .map((value) => value.trim())
              .filter(
                (value) =>
                  value &&
                  !symptomOptions.some(
                    (symptom) => symptom.toLowerCase() === value.toLowerCase(),
                  ),
              )
              .map((value, index) => (
                <Pressable
                  key={`custom-${index}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove ${value} symptom`}
                  accessibilityState={{ selected: true }}
                  disabled={disabled}
                  onPress={() =>
                    setEntry((previous) => ({
                      ...previous,
                      symptoms: toggleSymptom(previous.symptoms, value),
                    }))
                  }
                  style={[g.symptomChip, g.symptomChipSelected]}
                >
                  <Text style={g.tagText}>{value} ×</Text>
                </Pressable>
              ))}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: moreSymptoms }}
              disabled={disabled}
              onPress={() => setMoreSymptoms((value) => !value)}
              style={[g.borderlessChoice, g.choiceHighlight]}
            >
              <Text style={g.tagText}>+ Other</Text>
            </Pressable>
          </View>
          {(moreSymptoms ||
            (!!initialField && initialField === "symptoms")) && (
            <ThemedInput
              accessibilityLabel="Symptoms"
              value={entry.symptoms}
              editable={!disabled}
              onChangeText={(value) =>
                setEntry((previous) => ({ ...previous, symptoms: value }))
              }
              maxLength={5000}
              multiline
              placeholder="Add symptoms, separated by commas"
              placeholderTextColor={theme.colors.placeholder}
            />
          )}
        </View>
        <View style={g.formSection}>
          <FormSectionHeading title="Mood" />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{
              flexGrow: 1,
              justifyContent: "space-between",
              gap: 4,
            }}
          >
            {moodOptions.map((mood) => (
              <Pressable
                key={mood}
                accessibilityRole="button"
                accessibilityLabel={`${mood} mood`}
                accessibilityState={{ selected: entry.mood === mood }}
                disabled={disabled}
                onPress={() =>
                  setEntry((previous) => ({
                    ...previous,
                    mood: previous.mood === mood ? "" : mood,
                  }))
                }
                style={g.moodChoice}
              >
                <FlowerMood mood={mood} selected={entry.mood === mood} />
                <View
                  style={[
                    g.moodLabel,
                    entry.mood === mood && {
                      backgroundColor: theme.colors.roseWash,
                    },
                  ]}
                >
                  <Text style={g.tagText}>{mood}</Text>
                </View>
              </Pressable>
            ))}
          </ScrollView>
          <Pressable
            accessibilityRole="button"
            disabled={disabled}
            onPress={() => setCustomMood((value) => !value)}
          >
            <Text style={g.caption}>
              Use your own words {customMood ? "▴" : "▾"}
            </Text>
          </Pressable>
          {(customMood ||
            (!!entry.mood &&
              !moodOptions.some((mood) => mood === entry.mood))) && (
            <ThemedInput
              accessibilityLabel="Mood"
              editable={!disabled}
              value={entry.mood}
              maxLength={200}
              onChangeText={(value) =>
                setEntry((previous) => ({ ...previous, mood: value }))
              }
            />
          )}
        </View>
        <View style={g.formSection}>
          <FormSectionHeading
            title={past ? "Notes" : "A little space for your thoughts"}
          />
          <View style={{ paddingHorizontal: theme.spacing.xs, paddingBottom: theme.spacing.xs }}>
            <ThemedInput
              accessibilityLabel="Notes"
              autoFocus={editing && initialField === "notes"}
              editable={!disabled}
              value={entry.notes}
              onChangeText={(value) =>
                setEntry((previous) => ({ ...previous, notes: value }))
              }
              multiline
              maxLength={5000}
              placeholder="Anything you’d like to remember…"
              placeholderTextColor={theme.colors.placeholder}
              style={g.noteInput}
            />
          </View>
        </View>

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
  const { ready, data, onboarding } = useCycleData();
  if (!ready)
    return (
      <EditSheet title="Loading your check-in…" onClose={props.onClose}>
        <Text>Your saved entry is loading.</Text>
      </EditSheet>
    );
  return (
    <EntryTone
      tone={
        props.day < today && !recentCycleDay(data, onboarding, props.day, today)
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
