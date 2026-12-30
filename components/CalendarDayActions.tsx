import { DecisionDialog } from "./DecisionDialog";
import { useRef, useState } from "react";
import { Pressable, View, ScrollView, useWindowDimensions } from "react-native";
import { SymbolView } from "expo-symbols";
import { useCycleData } from "./CycleDataProvider";
import { useAppTheme } from "./ThemeProvider";
import { useToday } from "./useToday";
import { HistoryModal } from "./HistoryModal";
import { Text } from "./Themed";
import { ModalCloseButton } from "./ModalCloseButton";
import { parseDate } from "@/utils/cycle";
import { cycleSchedule, cycleTimeline } from "@/utils/cycleModel";
import { addPredictionExclusion } from "@/utils/predictionActions";
import { calendarDayActionState } from "@/utils/calendarDayActionState";

export type CalendarActionTarget = { day: string; x?: number; y?: number };
type Removal = "prediction" | "log" | "clear";
export function CalendarDayActions({ target, onClose, onEdit }: { target: CalendarActionTarget; onClose: () => void; onEdit: () => void }) {
  const { day, x, y } = target;
  const { data, onboarding, changeTrackingSettings, removeCycleMark } = useCycleData();
  const { theme, styles: g } = useAppTheme();
  const today = useToday();
  const viewport = useWindowDimensions();
  const schedule = cycleSchedule(data, onboarding, today);
  const timeline = cycleTimeline(data, onboarding, today, parseDate(day), schedule);
  const state = calendarDayActionState(data, day, today, timeline.predicted[day], timeline.phases[day]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<Removal>();
  const running = useRef(false);
  const run = async (mode: Removal) => {
    if (running.current) return;
    running.current = true; setBusy(true); setError("");
    try {
      if (mode === "prediction") {
        if (data.pendingDays?.[day]) await removeCycleMark([day], { clearContent: false, removePending: true });
        else await changeTrackingSettings(settings => ({
          predictionExclusions: addPredictionExclusion(settings, { from: day, through: day }),
        }));
      } else {
        // The existing cycle write transaction updates the single selected
        // date and prediction exclusion together; diary pages are separate.
        await removeCycleMark([day], { clearContent: mode === "clear" });
      }
      onClose();
    } catch {
      setError("Could not save this change. Please try again.");
      setConfirm(undefined);
    } finally { running.current = false; setBusy(false); }
  };
  const width = Math.min(300, Math.max(1, viewport.width - 24));
  const height = Math.min(220, Math.max(1, viewport.height - 32));
  const anchorX = x ?? viewport.width / 2;
  const anchorY = y ?? viewport.height / 2;
  const left = Math.max(12, Math.min(viewport.width - width - 12, anchorX - width / 2));
  const above = anchorY >= height + 24 || viewport.height - anchorY < height + 24;
  const top = Math.max(12, Math.min(viewport.height - height - 12, above ? anchorY - height - 12 : anchorY + 12));
  const tip = Math.max(20, Math.min(width - 20, anchorX - left));
  const row = (label: string, icon: "eye" | "trash", onPress: () => void) => (
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", minHeight: 44, gap: 12, paddingHorizontal: 8,
        backgroundColor: pressed ? theme.colors.roseWash : "transparent", borderRadius: theme.radius.sm })}>
      <SymbolView name={icon === "eye" ? { ios: "eye", android: "visibility", web: "visibility" }
        : { ios: "trash", android: "delete_outline", web: "delete_outline" }} size={20} tintColor={icon === "trash" ? theme.colors.rose : theme.colors.text} />
      <Text style={[g.label, { flex: 1, color: icon === "trash" ? theme.colors.rose : theme.colors.text }]}>{label}</Text>
    </Pressable>
  );
  const rule = <View style={{ height: 1, backgroundColor: theme.colors.border }} />;
  return <HistoryModal visible transparent animationType="fade" onRequestClose={() => { if (!busy) onClose(); }}>
    <Pressable accessibilityLabel="Close date options" style={{ flex: 1, backgroundColor: theme.colors.overlay }} onPress={() => { if (!busy) onClose(); }} />
    <View accessibilityViewIsModal style={[g.card, { position: "absolute", left, top, width, height, padding: 10, backgroundColor: theme.colors.surface }]}>
      <View pointerEvents="none" style={{ position: "absolute", left: tip - 9, ...(above ? { bottom: -8 } : { top: -8 }),
        width: 16, height: 16, transform: [{ rotate: "45deg" }], backgroundColor: theme.colors.surface }} />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 6 }}>
        <SymbolView name={{ ios: "calendar", android: "calendar_today", web: "calendar_today" }} size={19} tintColor={theme.colors.text} />
        <Text accessibilityRole="header" style={[g.label, { flex: 1 }]}>{parseDate(day).toLocaleDateString(undefined, { month: "long", day: "numeric" })}</Text>
        <ModalCloseButton label="Close date options" onPress={onClose} disabled={busy} />
      </View>
      {rule}
      <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {row("View day", "eye", onEdit)}
        {state.recorded || state.estimate ? <>
          {rule}
          {row(state.recorded ? "Remove cycle log" : "Remove cycle prediction", "trash", () => setConfirm(state.recorded ? "log" : "prediction"))}
        </> : null}
        {state.clearAllowed && <>
          {rule}
          {row("Clear ALL logs and data", "trash", () => setConfirm("clear"))}
        </>}
        {!!error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
      </ScrollView>
      {confirm && <DecisionDialog title={confirm === "prediction" ? "Remove cycle prediction?" : confirm === "log" ? "Remove cycle log?" : "Clear ALL logs and data?"}
        message={confirm === "prediction" ? "Remove this day's estimate without changing other recorded days."
          : confirm === "log" ? "Remove this day's cycle marker and prevent a replacement prediction. Check-in content will stay."
          : "Clear this day's cycle log, mood, symptoms, notes, and daily reflection. Private journal pages and pregnancy reports stay."}
        confirmLabel={confirm === "clear" ? "Clear ALL" : "Remove"} busy={busy} onCancel={() => setConfirm(undefined)}
        onConfirm={() => void run(confirm)} />}
    </View>
  </HistoryModal>;
}
