import { useState } from "react";
import { TextInput, View } from "react-native";
import { useCycleData } from "./CycleDataProvider";
import { useAppTheme } from "./ThemeProvider";
import { ActionButton } from "./ActionButton";
import { Text } from "./Themed";
import { ClearCycleData } from "./ClearCycleData";
import { useRecordDraft } from "@/hooks/useRecordDraft";
import { userError } from "@/src/services/diagnostics";
export function CycleSettings() {
  const { ready, onboarding, patchCycleSettings } = useCycleData();
  const { styles: g } = useAppTheme();
  const draft = useRecordDraft(
    "cycle-settings",
    {
      cycleLength: onboarding.cycleLength,
      periodLength: onboarding.periodLength,
      ovulationDay:
        onboarding.ovulationDay ??
        Math.min(
          onboarding.cycleLength,
          Math.max(onboarding.periodLength + 1, onboarding.cycleLength - 13),
        ),
    },
    ready,
  );
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  if (!ready)
    return <Text style={g.body}>Loading your saved cycle settings…</Text>;
  const save = async () => {
    const v = draft.value;
    if (
      !Number.isInteger(v.cycleLength) ||
      v.cycleLength < 15 ||
      v.cycleLength > 90 ||
      !Number.isInteger(v.periodLength) ||
      v.periodLength < 1 ||
      v.periodLength > 20 ||
      v.periodLength >= v.cycleLength ||
      !Number.isInteger(v.ovulationDay) ||
      v.ovulationDay <= v.periodLength ||
      v.ovulationDay > v.cycleLength
    ) {
      setMessage(
        "Enter 15–90 cycle days, 1–20 menstrual days, and an ovulation day after menstruation within that cycle.",
      );
      return;
    }
    setBusy(true);
    try {
      await patchCycleSettings({
        ...v,
        completed: true,
        cycleLengthKnown: true,
        periodLengthKnown: true,
        useCustomLengths: true,
      });
      await draft.clear();
      setMessage("Cycle settings saved.");
    } catch (error) {
      setMessage(userError(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={g.stack}>
      <View style={[g.card, g.stack]}>
        <Text style={g.sectionHeading}>Cycle settings</Text>
        {(
          [
            ["cycleLength", "Cycle length · days"],
            ["periodLength", "Menstrual duration · days"],
            ["ovulationDay", "Ovulation · cycle day"],
          ] as const
        ).map(([key, label]) => (
          <View key={key}>
            <Text style={g.label}>{label}</Text>
            <TextInput
              accessibilityLabel={label}
              keyboardType="number-pad"
              value={
                Number.isNaN(draft.value[key]) ? "" : String(draft.value[key])
              }
              onChangeText={(text) => {
                draft.setValue((p) => ({
                  ...p,
                  [key]: text === "" ? NaN : Number(text),
                }));
                setMessage("");
              }}
              editable={!busy}
              style={g.input}
            />
          </View>
        ))}
        <ActionButton
          variant="primary"
          disabled={busy}
          onPress={() => {
            void save();
          }}
        >
          {busy ? "Saving…" : "Save cycle settings"}
        </ActionButton>
        {!!message && (
          <Text accessibilityLiveRegion="polite" style={g.body}>
            {message}
          </Text>
        )}
      </View>
      <ClearCycleData />
    </View>
  );
}
