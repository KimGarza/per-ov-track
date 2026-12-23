import { pregnancyTrackerVisible } from "@/utils/cycleAnchors";
import { ThemedInput } from "./ThemedInput";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { useCycleData } from "./CycleDataProvider";
import { useAppTheme } from "./ThemeProvider";
import { Text } from "./Themed";
import { ClearCycleData } from "./ClearCycleData";
import { useRecordDraft } from "@/hooks/useRecordDraft";
import { predictionRevision } from "@/utils/predictionActions";
import { ActionButton } from "./ActionButton";
import { userError } from "@/src/services/diagnostics";
export function CycleSettings() {
  const { ready, data, onboarding, patchCycleSettings, changeTrackingSettings } = useCycleData();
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
  const savedFields = {
    cycleLength: String(saved.cycleLength),
    periodLength: String(saved.periodLength),
    ovulationDay: String(saved.ovulationDay),
  };
  const draft = useRecordDraft("cycle-settings", savedFields, ready);
  const fieldText = (key: keyof typeof savedFields) => {
    const value = draft.value[key];
    return value == null ? "" : String(value);
  };
  const changed = (Object.keys(savedFields) as (keyof typeof savedFields)[]).some(key => fieldText(key) !== savedFields[key]);
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  if (!ready)
    return <Text style={g.body}>Loading your saved cycle settings…</Text>;
  const save = async (predictionsOnly = false) => {
    const v = {
      cycleLength: Number(fieldText("cycleLength")),
      periodLength: Number(fieldText("periodLength")),
      ovulationDay: Number(fieldText("ovulationDay")),
      predictionsEnabled: saved.predictionsEnabled,
    };
    setMessage("");
    if (!predictionsOnly && (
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
    )) {
      setMessage(
        "Enter 15–90 cycle days, 1–20 menstrual days, and an ovulation day after menstruation within that cycle.",
      );
      return;
    }
    setBusy(true);
    try {
      if (predictionsOnly) {
        await patchCycleSettings({ predictionsEnabled: !saved.predictionsEnabled });
        return;
      }
      await patchCycleSettings({
        ...v,
        completed: true,
        cycleLengthKnown: true,
        periodLengthKnown: true,
        useCustomLengths: v.cycleLength !== saved.cycleLength || v.periodLength !== saved.periodLength || v.ovulationDay !== saved.ovulationDay ? true : onboarding.useCustomLengths,
      }, draft.commitGuard());
      draft.markSaved({ cycleLength: String(v.cycleLength), periodLength: String(v.periodLength), ovulationDay: String(v.ovulationDay) });
      setMessage("Cycle settings saved.");
    } catch (error) {
      setMessage(userError(error));
    } finally {
      setBusy(false);
    }
  };
  const predictions = saved.predictionsEnabled;
  const toggleDisabled = busy || !draft.ready;
  const row = { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 } as const;
  return (
    <View style={g.stack}>
      <View style={g.stack}>
        <Text style={g.sectionHeading}>Preferences</Text>
        {!!message && <Text accessibilityRole={message === "Cycle settings saved." ? undefined : "alert"} accessibilityLiveRegion="polite" style={message === "Cycle settings saved." ? g.body : g.errorText}>{message}</Text>}
        <Text style={g.caption}>Cycle length counts from one period start to the next. Menstrual duration counts days of bleeding.</Text>
        {([
          { label: "Show predicted dates", checked: predictions, change: () => save(true) },
          { label: "Show pregnancy tracker", checked: pregnancyTrackerVisible(onboarding, data),
            change: () => patchCycleSettings({ showPregnancyTracker: !pregnancyTrackerVisible(onboarding, data) }) },
          { label: "Show pregnancy weeks on Month", checked: !!onboarding.showPregnancyWeeks,
            change: () => patchCycleSettings({ showPregnancyWeeks: !onboarding.showPregnancyWeeks }) },
        ]).map(({ label, checked, change }) => <View key={label} style={row}>
          <Text style={g.label}>{label}</Text>
          <Pressable accessibilityRole="switch" accessibilityLabel={label}
            accessibilityState={{ checked, disabled: toggleDisabled }} disabled={toggleDisabled}
            onPress={() => { void change().catch(error => setMessage(userError(error))); }}
            style={{ minHeight: 44, justifyContent: "center", opacity: toggleDisabled ? 0.5 : 1 }}>
            <View style={{ width: 46, height: 26, padding: 3, borderRadius: 13, justifyContent: "center",
              alignItems: checked ? "flex-end" : "flex-start",
              backgroundColor: checked ? theme.colors.primaryAction : theme.colors.muted }}>
              <View style={{ width: 20, height: 20, borderRadius: 10, backgroundColor: theme.colors.surface }} />
            </View>
          </Pressable>
        </View>)}
        {(
          [
            ["cycleLength", "Cycle length · days"],
            ["periodLength", "Menstrual duration · days"],
            ["ovulationDay", "Ovulation · cycle day"],
          ] as const
        ).map(([key, label]) => (
          <View key={key} style={row}>
            <Text style={[g.label, { flex: 1 }]}>{label}</Text>
            <ThemedInput
              accessibilityLabel={label}
              keyboardType="number-pad"
              maxLength={2}
              value={fieldText(key)}
              onChangeText={(text) => {
                draft.setValue((p) => ({
                  ...p,
                  [key]: text.replace(/\D/g, ""),
                }));
                setMessage("");
              }}
              onBlur={() => { if (changed && !busy && draft.ready) void save(); }}
              editable={!busy && draft.ready}
              style={{ width: 64, textAlign: "center" }}
            />
          </View>
        ))}

      </View>
      <ActionButton disabled={busy || onboarding.predictionRefresh === predictionRevision(data, onboarding)} onPress={async () => {
        setBusy(true); setMessage("");
        try {
          await changeTrackingSettings((settings, current) => {
            const next = { ...settings, predictionExclusions: [] };
            return { predictionExclusions: [], predictionRefresh: predictionRevision(current, next) };
          });
        } catch (error) { setMessage(userError(error)); } finally { setBusy(false); }
      }}>{onboarding.predictionRefresh === predictionRevision(data, onboarding) ? "Updated" : "Update predicted cycles"}</ActionButton>
      <ClearCycleData />
    </View>
  );
}
