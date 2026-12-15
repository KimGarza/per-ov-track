import { bleedingColor, DropMarker, FlowerMarker } from "./CycleMarkers";
import { recentCycleDay, periodStarts } from "@/utils/cycleModel";
import { userError } from "@/src/services/diagnostics";
import { DraftReview } from "./DraftReview";
import { useRecordDraft } from "@/hooks/useRecordDraft";
import { DraftResetError } from "@/src/services/sync/engine";
import { useToday } from "./useToday";
import { CycleOptions } from "./CycleOptions";
import { useState, useEffect, useRef } from "react";
import { Platform, Pressable, ScrollView, TextInput, type TextStyle, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { Text } from "@/components/Themed";
import { holidayFor } from "@/utils/faith";
import {
  daysBetween,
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
import { Encouragement, FlowerMood, FormSectionHeading } from "./EntryControls";

function DayEditorForm({
  day,
  initialField,
  onClose,
  predictedKind,
  predictionWindow,
}: {
  day: string;
  initialField?: keyof JournalEntry;
  onClose: () => void;
  predictedKind?: CycleKind;
  predictionWindow?: { from: string; through: string };
}) {
  const { theme, styles: g } = useAppTheme();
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
  } = {
    entry: data.journal[day] ?? { mood: "", symptoms: "", notes: "" },
    kind: data.days[day] ?? (future ? (predictedKind ?? null) : null),
    confirmed: !data.pendingDays?.[day],
    observation: data.observations?.[day],
  };
  const nearbyStart = [
    ...periodStarts(data, today),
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
      replacesStart: flow === "spotting" ? undefined : p.replacesStart,
      observation: {
        ...(p.observation?.kind === "menstrual" ? p.observation : {}),
        kind: "menstrual",
        flow,
        bleedingType: flow === "spotting" ? "spotting" : "period",
        ...(flow === "spotting" && { periodPosition: "unknown", periodStart: undefined }),
      },
    }));
  const setMucus = (mucus: CervicalMucus | undefined) =>
    draft.setValue((p) => ({
      ...p,
      observation: { kind: "ovulation", mucus },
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
      const periodPosition = p.observation.periodPosition === value ? undefined : value;
      const previousStart = p.observation.periodStart === day ? undefined : p.observation.periodStart;
      const inferredStart = nearbyStart && nearbyStart <= day ? nearbyStart : undefined;
      const periodStart = periodPosition === "start"
        ? day
        : periodPosition === "end" ? previousStart ?? inferredStart : undefined;
      return {
        ...p,
        replacesStart: undefined,
        observation: { ...p.observation, periodPosition, periodStart },
      };
    });
  const [moreSymptoms, setMoreSymptoms] = useState(false);
  const [customMood, setCustomMood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [notesFocused, setNotesFocused] = useState(false);
  const cancel = () => {
    void draft
      .reset()
      .catch(() => setError("Your draft could not be discarded."));
    setEditing(false);
    setError(null);
    setMoreSymptoms(false);
    setCustomMood(false);
  };
  const save = async () => {
    if (busy || !ready || !editing || future) return;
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
          ? { ...(observation?.kind === "menstrual" ? observation : {}), kind, flow }
          : observation,
        draft.value.replacesStart,
        draft.commitGuard(),
      );
      draft.markSaved();
      if (past) {
        setEditing(false);
        setSaved(true);
      } else onClose();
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
  const hasRecord = !!data.journal[day] || !!data.days[day] || !!data.observations?.[day];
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
        disabled={busy || !ready}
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
        <Encouragement day={day} />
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
          {!kind && (
            <View style={g.stack}>
              <View style={g.tagRow}>
                <Pressable accessibilityRole="button" accessibilityState={{ selected: !!bleeding }} disabled={disabled} style={[g.borderlessChoice, g.choiceHighlight, { flex: 1 }, !!bleeding && g.filledSelection]} onPress={() => updateOther({ bleeding: bleeding ? undefined : 1 })}>
                  <Text style={g.tagText}>{bleeding ? "✓  " : ""}Bleeding</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityState={{ selected: !!discharge }} disabled={disabled} style={[g.borderlessChoice, g.choiceHighlight, { flex: 1 }, !!discharge && g.filledSelection]} onPress={() => updateOther({ discharge: discharge ? undefined : "discharge" })}>
                  <Text style={g.tagText}>{discharge ? "✓  " : ""}Discharge</Text>
                </Pressable>
              </View>
              {bleeding && (
                <View style={g.stack}>
                  <Text style={g.label}>Bleeding amount</Text>
                  <View style={g.tagRow}>
                    {bleedingAmounts.map((amount) => (
                      <Pressable key={amount} disabled={disabled} accessibilityRole="button" accessibilityLabel={`Bleeding amount ${amount} of ${bleedingAmounts.length}`} accessibilityState={{ selected: bleeding === amount }} style={[g.borderlessChoice, { flex: 1 }]} onPress={() => updateOther({ bleeding: amount })}>
                        <View style={[g.iconHighlight, bleeding === amount && g.filledSelection]}>
                          <DropMarker color={bleedingColor(amount, theme.colors.todayPeriod)} size={24} />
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
            <View style={g.stack}>
              {observation?.kind === "menstrual" &&
                observation.bleedingType === "period" &&
                flow !== "spotting" && (
                  <>
                    <Text style={g.label}>Period timing (optional)</Text>
                    <View style={g.tagRow}>
                      {(
                        [
                          ["start", "First day?"],
                          ["end", "Last day?"],
                        ] as const
                      ).map(([value, label]) => (
                        <Pressable
                          key={value}
                          disabled={disabled}
                          accessibilityRole="button"
                          accessibilityState={{
                            selected: observation.periodPosition === value,
                          }}
                          onPress={() => togglePeriodBoundary(value)}
                          style={[
                            g.tag,
                            observation.periodPosition === value &&
                              g.tagSelected,
                          ]}
                        >
                          <Text style={g.tagText}>{label}</Text>
                        </Pressable>
                      ))}
                    </View>
                    {observation.periodPosition === "end" && (
                      <TextInput
                        accessibilityLabel="This period started (optional)"
                        placeholder="Period start YYYY-MM-DD, if known"
                        value={observation.periodStart ?? ""}
                        editable={!disabled}
                        maxLength={10}
                        onChangeText={(value) =>
                          setObservation({ periodStart: value || undefined })
                        }
                        style={g.input}
                      />
                    )}
                  </>
                )}
              {nearbyStart &&
                observation?.kind === "menstrual" &&
                observation.periodPosition === "start" && (
                  <Pressable
                    disabled={disabled}
                    accessibilityRole="checkbox"
                    accessibilityState={{
                      checked: draft.value.replacesStart === nearbyStart,
                    }}
                    onPress={() =>
                      draft.setValue((p) => ({
                        ...p,
                        replacesStart: p.replacesStart
                          ? undefined
                          : nearbyStart,
                      }))
                    }
                    style={g.choiceRow}
                  >
                    <Text style={g.body}>
                      {draft.value.replacesStart ? "✓ " : ""}Correct the
                      previously recorded start ({nearbyStart}) to this date
                    </Text>
                  </Pressable>
                )}
              <Text style={g.caption}>
                Missing days stay unknown. Spotting does not automatically start
                a new cycle.
              </Text>
            </View>
          )}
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
            <TextInput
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
              style={g.input}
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
            <TextInput
              accessibilityLabel="Mood"
              editable={!disabled}
              value={entry.mood}
              maxLength={200}
              onChangeText={(value) =>
                setEntry((previous) => ({ ...previous, mood: value }))
              }
              style={g.input}
            />
          )}
        </View>
        <View style={g.formSection}>
          <FormSectionHeading
            title={past ? "Notes" : "A little space for your thoughts"}
          />
          <View style={{ paddingHorizontal: theme.spacing.xs, paddingBottom: theme.spacing.xs }}>
            <TextInput
              accessibilityLabel="Notes"
              onFocus={() => setNotesFocused(true)}
              onBlur={() => setNotesFocused(false)}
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
              style={[g.input, g.noteInput, {
                borderColor: notesFocused ? theme.colors.primaryAction : theme.colors.backgroundBorder,
                outlineColor: Platform.OS === "web" ? theme.colors.primaryAction : undefined,
              } as TextStyle]}
            />
          </View>
        </View>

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
