import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { useCycleData } from "./CycleDataProvider";
import { useAppTheme } from "./ThemeProvider";
import { ActionButton } from "./ActionButton";
import { Text } from "./Themed";
import { ClearCycleData } from "./ClearCycleData";
import { useRecordDraft } from "@/hooks/useRecordDraft";
import { userError } from "@/src/services/diagnostics";
export function CycleSettings() {
  const { ready, onboarding, patchCycleSettings } = useCycleData();
  const { styles: g, theme } = useAppTheme();
  const saved = {
      cycleLength: onboarding.cycleLength,
      periodLength: onboarding.periodLength,
      ovulationDay:
        onboarding.ovulationDay ??
        Math.min(
          onboarding.cycleLength,
          Math.max(onboarding.periodLength + 1, onboarding.cycleLength - 13),
        ),
      predictionsEnabled: onboarding.predictionsEnabled !== false,
  };
  const draft = useRecordDraft("cycle-settings", saved, ready);
  const changed = JSON.stringify({ ...saved, ...draft.value }) !== JSON.stringify(saved);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  if (!ready)
    return <Text style={g.body}>Loading your saved cycle settings…</Text>;
  const save = async () => {
    const v = { ...saved, ...draft.value };
    setMessage("");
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
        useCustomLengths: v.cycleLength !== saved.cycleLength || v.periodLength !== saved.periodLength || v.ovulationDay !== saved.ovulationDay ? true : onboarding.useCustomLengths,
      });
      await draft.clear();
      setMessage("Cycle settings saved.");
    } catch (error) {
      setMessage(userError(error));
    } finally {
      setBusy(false);
    }
  };
  const predictions = draft.value.predictionsEnabled ?? saved.predictionsEnabled;
  const toggleDisabled = busy || !draft.ready;
  const row = { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 } as const;
  return (
    <View style={g.stack}>
      <View style={g.stack}>
        <Text style={g.sectionHeading}>Preferences</Text>
        {!!message && <Text accessibilityRole={message === "Cycle settings saved." ? undefined : "alert"} accessibilityLiveRegion="polite" style={message === "Cycle settings saved." ? g.body : g.errorText}>{message}</Text>}
        <Text style={g.caption}>Cycle length counts from one period start to the next. Menstrual duration counts days of bleeding.</Text>
        <View style={row}>
          <Text style={g.label}>Show predicted dates</Text>
          <Pressable
            accessibilityRole="switch"
            accessibilityLabel="Show predicted dates"
            accessibilityState={{ checked: predictions, disabled: toggleDisabled }}
            disabled={toggleDisabled}
            onPress={() => {
              draft.setValue((value) => ({ ...value, predictionsEnabled: !predictions }));
              setMessage("");
            }}
            style={{ minHeight: 44, justifyContent: "center", opacity: toggleDisabled ? 0.5 : 1 }}
          >
            <View style={{ width: 46, height: 26, padding: 3, borderRadius: 13, justifyContent: "center",
              alignItems: predictions ? "flex-end" : "flex-start",
              backgroundColor: predictions ? theme.colors.primary : theme.colors.muted }}>
              <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: theme.colors.surface }} />
            </View>
          </Pressable>
        </View>
        {(
          [
            ["cycleLength", "Cycle length · days"],
            ["periodLength", "Menstrual duration · days"],
            ["ovulationDay", "Ovulation · cycle day"],
          ] as const
        ).map(([key, label]) => (
          <View key={key} style={row}>
            <Text style={[g.label, { flex: 1 }]}>{label}</Text>
            <TextInput
              accessibilityLabel={label}
              keyboardType="number-pad"
              maxLength={2}
              value={
                Number.isNaN(draft.value[key]) ? "" : String(draft.value[key])
              }
              onChangeText={(text) => {
                draft.setValue((p) => ({
                  ...p,
                  [key]: /^\d{1,2}$/.test(text) ? Number(text) : NaN,
                }));
                setMessage("");
              }}
              editable={!busy}
              style={[g.input, { width: 64, textAlign: "center" }]}
            />
          </View>
        ))}
        {changed && <View style={g.tagRow}>
          <ActionButton variant="primary" disabled={busy || !draft.ready} onPress={() => void save()}>{busy ? "Saving…" : "Save cycle settings"}</ActionButton>
          <ActionButton disabled={busy} onPress={() => {
            setMessage("");
            void draft.clear().catch((error) => setMessage(userError(error)));
          }}>Cancel</ActionButton>
        </View>}
      </View>
      <ClearCycleData />
    </View>
  );
}
