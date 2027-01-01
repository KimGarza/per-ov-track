import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { SymbolView } from "expo-symbols";
import type { useRecordDraft } from "@/hooks/useRecordDraft";
import { parseDate, addDays, bleedingAmounts, dischargeObservations, otherSymptoms, type CycleData, type CycleKind,
  type CycleObservation, type JournalEntry, type PeriodFlow, type CervicalMucus } from "@/utils/cycle";
import type { CycleOnboarding } from "@/utils/onboarding";
import type { PregnancyEdit } from "@/utils/pregnancyEdits";
import { isAtypicalEntry } from "@/utils/cycleAnchors";
import { ActionButton } from "./ActionButton";
import { CycleOptions } from "./CycleOptions";
import { bleedingColor, DropMarker, FlowerMarker } from "./CycleMarkers";
import { FormSectionHeading } from "./EntryControls";
import { PeriodTiming } from "./PeriodTiming";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

export type CheckInRecord = {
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
};

export function useCheckInCycleFields({ draft, record, day, data, onboarding, nearbyStart }: {
  draft: ReturnType<typeof useRecordDraft<CheckInRecord>>; record: CheckInRecord;
  day: string; data: CycleData; onboarding: CycleOnboarding; nearbyStart?: string;
}) {
  const { kind, confirmed, observation } = draft.value;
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
      const last = !first && (p.observation.periodPosition === "end" || !!p.observation.periodEnd);
      const nextFirst = value === "start" && !first;
      const nextLast = value === "end" && !last;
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

  return { draft, data, nearbyStart, kind, confirmed, observation, bleeding, discharge, flow, mucus,
    updateOther, setKind, setConfirmed, setFlow, setMucus, setObservation, togglePeriodBoundary,
    suspicious, needsAnchorChoice, confirmKind, irregular, earlierBleeding, needsStartChoice, chooseStart };
}

export function CheckInCycleFields({ fields, day, past, future, disabled, pregnancyReport, pregnancySummary,
  hasDatedPregnancyContent, openPregnancy }: {
  fields: ReturnType<typeof useCheckInCycleFields>; day: string; past: boolean; future: boolean; disabled: boolean;
  pregnancyReport: boolean; pregnancySummary: ReactNode; hasDatedPregnancyContent: boolean; openPregnancy: () => void;
}) {
  const { theme, styles: g, name } = useAppTheme();
  const shortDate = (date: string) => parseDate(date).toLocaleDateString(undefined, { month: "short", day: "numeric" });
  const [choiceWidth, setChoiceWidth] = useState(0);
  const choiceLabelSize = choiceWidth > 0
    ? Math.max(11, Math.min(g.choiceTileLabel.fontSize, Math.floor((choiceWidth / 3 - theme.spacing.sm * 2) / 5.6)))
    : g.choiceTileLabel.fontSize;
  const { draft, data, nearbyStart, kind, confirmed, observation, bleeding, discharge, flow, mucus,
    updateOther, setKind, setConfirmed, setFlow, setMucus, setObservation, togglePeriodBoundary,
    suspicious, needsAnchorChoice, confirmKind, irregular, earlierBleeding, needsStartChoice, chooseStart } = fields;
  return (
    <View style={g.formSection}>
      <FormSectionHeading
        title={
          past || future ? "Your cycle on this day" : "Your cycle today"
        }
      />
      <View style={g.row} onLayout={({ nativeEvent }) => setChoiceWidth(nativeEvent.layout.width)}>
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
              { minWidth: 0, paddingHorizontal: theme.spacing.xs },
              kind === option.value && g.choiceTileSelected,
              future && g.disabled,
            ]}
          >
            {option.value === "ovulation" ? <FlowerMarker outlined color={kind === option.value ? theme.colors.primaryActionText : theme.colors.text} size={32} /> : <SymbolView
              name={option.symbol}
              size={32}
              tintColor={
                kind === option.value
                  ? theme.colors.primaryActionText
                  : theme.colors.text
              }
            />}
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              minimumFontScale={0.55}
              style={[
                g.choiceTileLabel,
                { width: "100%", fontSize: choiceLabelSize },
                kind === option.value && { color: theme.colors.primaryActionText },
              ]}
            >
              {option.label}
            </Text>
          </Pressable>
        ))}
      </View>
      {!!kind && !!pregnancyReport && <ActionButton disabled={disabled} onPress={openPregnancy}>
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
            <Pressable accessibilityRole="button" accessibilityState={{ selected: hasDatedPregnancyContent }} disabled={disabled} style={[g.borderlessChoice, g.choiceHighlight, { flex: 1, flexDirection: "column", gap: 0 }, hasDatedPregnancyContent && g.filledSelection]} onPress={openPregnancy}>
              <Text style={[g.tagText, { textAlign: "center" }]}>{hasDatedPregnancyContent ? "✓  " : ""}Missed period</Text>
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
                      <DropMarker color={bleedingColor(amount, theme.colors.otherBleedingFlow)} size={24} outline={name === "grace" ? theme.colors.checkInBleedingAccent : undefined} />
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
        <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.sm, padding: theme.spacing.sm }}>
          <SymbolView name={{ ios: "exclamationmark.circle", android: "info", web: "info" }} size={22} tintColor={theme.colors.text} />
          <Text style={[g.body, { flex: 1 }]}>Are you sure this is {kind === "menstrual" ? "regular menstruation" : "ovulation"} rather than an irregular symptom?</Text>
        </View>
        <Text style={g.caption}>{suspicious.episodeEnd && data.observations?.[suspicious.episodeEnd]?.kind === "menstrual" &&
          (data.observations[suspicious.episodeEnd] as Extract<CycleObservation, {kind:"menstrual"}>).periodPosition === "end"
          ? "Your last logged period ended on " + shortDate(suspicious.episodeEnd)
          : "Your last qualifying cycle reference was " + shortDate(suspicious.day)}.</Text>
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
  );
}
