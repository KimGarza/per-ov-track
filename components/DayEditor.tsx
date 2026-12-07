import { bleedingColor, DropMarker, FlowerMarker } from "./CycleMarkers";
import { recentCycleDay, periodStarts } from "@/utils/cycleModel";
import { userError } from "@/src/services/diagnostics";
import { DraftReview } from "./DraftReview";
import { useRecordDraft } from "@/hooks/useRecordDraft";
import { useToday } from "./useToday";
import { CycleOptions } from "./CycleOptions";
import { useState, useEffect, useRef } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";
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
  const flow = observation?.kind === "menstrual" ? observation.flow : undefined;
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
            ? value === "menstrual" ? { kind: "menstrual", bleedingType: "period" } : { kind: "ovulation" }
            : undefined,
    }));
  const setConfirmed = (value: boolean | ((v: boolean) => boolean)) =>
    draft.setValue((p) => ({
      ...p,
      confirmed: typeof value === "function" ? value(p.confirmed) : value,
    }));
  const setFlow = (flow: PeriodFlow | undefined) =>
    draft.setValue((p) => ({
      ...p,
      observation: {
        ...(p.observation?.kind === "menstrual" ? p.observation : {}),
        kind: "menstrual",
        flow,
        ...(flow === "spotting"
          ? ({ bleedingType: "spotting", periodPosition: "unknown" } as const)
          : {}),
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
  const [moreSymptoms, setMoreSymptoms] = useState(false);
  const [customMood, setCustomMood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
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
      draft.assertUnchanged();
      await saveDay(
        day,
        kind,
        {
          mood: entry.mood.trim(),
          symptoms: entry.symptoms.trim(),
          notes: entry.notes.trim(),
        },
        confirmed,
        observation,
        draft.value.replacesStart,
      );
      await draft.clear();
      if (past) {
        setEditing(false);
        setSaved(true);
      } else onClose();
    } catch (e) {
      setError(
        userError(
          e,
          "Could not save your check-in. Your changes are still here; please try again.",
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
          {predictedKind === "menstrual" ? <DropMarker color={theme.colors.calendarPeriod} size={36} /> : <FlowerMarker color={theme.colors.calendarFertile} size={36} />}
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
                {option.value === "ovulation" ? <FlowerMarker color={kind === option.value ? theme.colors.onPrimary : theme.colors.calendarFertile} size={32} /> : <SymbolView
                  name={option.symbol}
                  size={32}
                  tintColor={
                    kind === option.value
                      ? theme.colors.onPrimary
                      : theme.colors.text
                  }
                />}
                <Text
                  style={[
                    g.choiceTileLabel,
                    kind === option.value && { color: theme.colors.onPrimary },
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
                <Pressable accessibilityRole="button" accessibilityState={{ selected: !!bleeding }} disabled={disabled} style={[g.tag, !!bleeding && g.tagSelected]} onPress={() => updateOther({ bleeding: bleeding ? undefined : 1 })}>
                  <Text style={g.tagText}>Bleeding</Text>
                </Pressable>
                <Pressable accessibilityRole="button" accessibilityState={{ selected: !!discharge }} disabled={disabled} style={[g.tag, !!discharge && g.tagSelected]} onPress={() => updateOther({ discharge: discharge ? undefined : "discharge" })}>
                  <Text style={g.tagText}>Discharge</Text>
                </Pressable>
              </View>
              {bleeding && (
                <View style={g.stack}>
                  <Text style={g.label}>Bleeding amount</Text>
                  <View style={g.tagRow}>
                    {bleedingAmounts.map((amount) => (
                      <Pressable key={amount} disabled={disabled} accessibilityRole="button" accessibilityLabel={`Bleeding amount ${amount} of ${bleedingAmounts.length}`} accessibilityState={{ selected: bleeding === amount }} style={[g.tag, bleeding === amount && g.tagSelected]} onPress={() => updateOther({ bleeding: amount })}>
                        <DropMarker color={bleedingColor(amount, theme.colors.todayPeriod)} size={24} />
                      </Pressable>
                    ))}
                  </View>
                </View>
              )}
              {discharge && (
                <View style={g.tagRow}>
                  {dischargeObservations.map((detail) => (
                    <Pressable key={detail} disabled={disabled} accessibilityRole="button" accessibilityLabel={detail} accessibilityState={{ selected: discharge === detail }} style={[g.tag, discharge === detail && g.tagSelected]} onPress={() => updateOther({ discharge: discharge === detail ? "discharge" : detail })}>
                      <Text style={g.tagText}>{detail.split(" ")[0]}</Text>
                    </Pressable>
                  ))}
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
                    <Text style={g.label}>Where are you in this period?</Text>
                    <View style={g.tagRow}>
                      {(
                        [
                          ["start", "Started this period"],
                          ["ongoing", "Ongoing"],
                          ["end", "Last bleeding day"],
                          ["unknown", "Not sure"],
                        ] as const
                      ).map(([value, label]) => (
                        <Pressable
                          key={value}
                          disabled={disabled}
                          accessibilityRole="button"
                          accessibilityState={{
                            selected: observation.periodPosition === value,
                          }}
                          onPress={() =>
                            setObservation({
                              periodPosition: value,
                              periodStart:
                                value === "start"
                                  ? day
                                  : (observation.periodStart ??
                                    (nearbyStart && nearbyStart <= day
                                      ? nearbyStart
                                      : undefined)),
                            })
                          }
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
                    {(observation.periodPosition === "end" ||
                      observation.periodPosition === "ongoing") && (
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
              <Pressable
                disabled={disabled}
                accessibilityRole="checkbox"
                accessibilityState={{
                  checked: !!(
                    observation?.kind === "menstrual" && observation.unexpected
                  ),
                }}
                onPress={() =>
                  setObservation({
                    unexpected: !(
                      observation?.kind === "menstrual" &&
                      observation.unexpected
                    ),
                  })
                }
                style={g.choiceRow}
              >
                <Text style={g.body}>
                  {observation?.kind === "menstrual" && observation.unexpected
                    ? "✓ "
                    : ""}
                  Outside my usual pattern
                </Text>
              </Pressable>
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
                  g.tag,
                  hasSymptom(entry.symptoms, symptom) && g.tagSelected,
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
                  style={[g.tag, g.tagSelected]}
                >
                  <Text style={g.tagText}>{value} ×</Text>
                </Pressable>
              ))}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: moreSymptoms }}
              disabled={disabled}
              onPress={() => setMoreSymptoms((value) => !value)}
              style={g.tag}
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
          <TextInput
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
            style={[g.input, g.noteInput]}
          />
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
            style={{ color: theme.colors.primary }}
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
