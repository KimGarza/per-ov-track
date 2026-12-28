import { DecisionDialog } from "./DecisionDialog";
import { useState } from "react";
import { Pressable, View, ScrollView, useWindowDimensions } from "react-native";
import { useCycleData } from "./CycleDataProvider";
import { useAppTheme } from "./ThemeProvider";
import { useToday } from "./useToday";
import { HistoryModal } from "./HistoryModal";
import { Text } from "./Themed";
import { ActionButton } from "./ActionButton";
import { addDays, rangeDates, parseDate } from "@/utils/cycle";
import { cycleSchedule, cycleTimeline } from "@/utils/cycleModel";
import { addPredictionExclusion, predictedEpisode } from "@/utils/predictionActions";

export type CalendarActionTarget = { day: string; x?: number; y?: number };
export function CalendarDayActions({ target, onClose, onEdit }: { target: CalendarActionTarget; onClose: () => void; onEdit: () => void }) {
  const { day, x, y } = target;
  const { data, onboarding, changeTrackingSettings, removeCycleMark, clearCheckInContent } = useCycleData();
  const { theme, styles: g } = useAppTheme();
  const today = useToday();
  const viewport = useWindowDimensions();
  const schedule = cycleSchedule(data, onboarding, today);
  const predicted = cycleTimeline(data, onboarding, today, parseDate(day), schedule).predicted[day];
  const logged = data.days[day] && !data.pendingDays?.[day];
  const hasObservation = !!data.observations?.[day];
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [confirm, setConfirm] = useState<string[]>();
  const [confirmClear, setConfirmClear] = useState(false);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await action(); onClose(); } catch { setError("Could not save this change. Please try again."); } finally { setBusy(false); }
  };
  const [predictionOptions, setPredictionOptions] = useState(false);
  const episode = predicted ? predictedEpisode(data, onboarding, today, day, predicted) : undefined;
  const removePrediction = (whole: boolean) => run(() => changeTrackingSettings(settings => ({
    predictionExclusions: addPredictionExclusion(settings, whole && episode
      ? { from: episode.cycleFrom, through: episode.cycleThrough } : { from: day, through: day, kind: predicted }),
  })));
  const supports = schedule.context.ovulationAnchors.find(anchor => anchor.support?.includes(day))?.support;
  const observation = data.observations?.[day];
  const period = schedule.context.periods.find(anchor => anchor.support?.includes(day) ||
    (observation?.kind === "menstrual" && anchor.day === observation.periodStart) ||
    (day >= anchor.day && day <= (anchor.episodeEnd ?? anchor.day)));
  const marks = (date: string) => data.days[date] ?? data.observations?.[date]?.kind;
  let from = day, through = day;
  while (marks(day) === "menstrual" && marks(addDays(from, -1)) === "menstrual" &&
    !schedule.context.periods.some(anchor => anchor.day === from)) from = addDays(from, -1);
  while (marks(day) === "menstrual" && marks(addDays(through, 1)) === "menstrual" &&
    !schedule.context.periods.some(anchor => anchor.day === addDays(through, 1))) through = addDays(through, 1);
  const recordedDates = [...new Set([...rangeDates(from, through), ...(supports ?? []), ...(period?.support ?? []),
    ...Object.entries(data.observations ?? {}).filter(([, item]) => period && item.kind === "menstrual" && item.periodStart === period.day)
      .map(([date]) => date),
  ])].filter(date => date <= today && !!marks(date) && !data.pendingDays?.[date]);
  const width = Math.min(290, viewport.width - 24);
  const left = Math.max(12, Math.min(viewport.width - width - 12, (x ?? viewport.width / 2) - width / 2));
  const bottom = y && y > 320 ? Math.max(12, viewport.height - y + 14) : undefined;
  return <HistoryModal visible transparent animationType="fade" onRequestClose={() => { if (!busy) onClose(); }}>
    <Pressable accessibilityLabel="Close date options" style={{ flex: 1, backgroundColor: theme.colors.overlay }} onPress={() => { if (!busy) onClose(); }} />
    <View style={[g.card, g.stack, { position: "absolute", left, width, padding: theme.spacing.sm,
      maxHeight: Math.max(160, bottom !== undefined ? viewport.height - bottom - 20 : viewport.height - 40),
      ...(bottom !== undefined ? { bottom } : { top: Math.max(10, Math.min(viewport.height - 320, (y ?? viewport.height / 3) + 12)) }) }]}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={g.stack}>
      <Text style={g.label}>{parseDate(day).toLocaleDateString(undefined, { month: "long", day: "numeric" })}</Text>
      {confirm ? <>
        <Text style={g.body}>Remove the cycle entry and its check-in content from {confirm.length} {confirm.length === 1 ? "day" : "days"}? Journal pages will stay.</Text>
        <ActionButton disabled={busy} onPress={() => void run(() => removeCycleMark(confirm, { clearContent: true }))}>Remove</ActionButton>
        <ActionButton variant="quiet" disabled={busy} onPress={() => setConfirm(undefined)}>Cancel</ActionButton>
      </> : <>
        <ActionButton variant="quiet" disabled={busy} onPress={onEdit}>{day <= today ? "Open day" : "View day"}</ActionButton>
        {!!predicted && !logged && <ActionButton disabled={busy} onPress={() => setPredictionOptions(true)}>Remove cycle prediction</ActionButton>}
        {(logged || hasObservation) && recordedDates.length > 0 &&
          <ActionButton disabled={busy} onPress={() => setConfirm(recordedDates)}>Remove logged cycle</ActionButton>}
      </>}
      {!!data.journal[day] && !confirm && <ActionButton disabled={busy} onPress={() => setConfirmClear(true)}>Clear logged content</ActionButton>}
      {confirmClear && <DecisionDialog title="Clear check-in content?"
        message="This clears the moods, symptoms, and notes for this day. Cycle marks and journal pages will stay."
        confirmLabel="Clear content" busy={busy} onCancel={() => setConfirmClear(false)}
        onConfirm={() => void run(() => clearCheckInContent(day))} />}
      {predictionOptions && <DecisionDialog title="Remove cycle prediction?"
        onCancel={() => setPredictionOptions(false)}
        choices={[
          { label: "This day", onSelect: () => { setPredictionOptions(false); void removePrediction(false); } },
          { label: "Entire prediction", onSelect: () => { setPredictionOptions(false); void removePrediction(true); } },
        ]} />}
      {!!error && <Text style={g.errorText}>{error}</Text>}
      </ScrollView>
    </View>
  </HistoryModal>;
}
