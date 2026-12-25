import { DecisionDialog } from "./DecisionDialog";
import { pregnancyEndTarget } from "@/utils/menstrualPregnancySave";
import { useState } from "react";
import { Pressable, View, ScrollView, useWindowDimensions } from "react-native";
import { useCycleData } from "./CycleDataProvider";
import { useAppTheme } from "./ThemeProvider";
import { useToday } from "./useToday";
import { HistoryModal } from "./HistoryModal";
import { Text } from "./Themed";
import { ActionButton } from "./ActionButton";
import { rangeDates, parseDate } from "@/utils/cycle";
import { cycleSchedule, cycleTimeline } from "@/utils/cycleModel";
import { addPredictionExclusion, predictedEpisode } from "@/utils/predictionActions";

export type CalendarActionTarget = { day: string; x?: number; y?: number };
export function CalendarDayActions({ target, onClose, onEdit }: { target: CalendarActionTarget; onClose: () => void; onEdit: () => void }) {
  const { day, x, y } = target;
  const { data, onboarding, changeTrackingSettings, removeCycleMark, confirmPredictions } = useCycleData();
  const { theme, styles: g } = useAppTheme();
  const today = useToday();
  const viewport = useWindowDimensions();
  const schedule = cycleSchedule(data, onboarding, today);
  const predicted = cycleTimeline(data, onboarding, today, parseDate(day), schedule).predicted[day];
  const logged = data.days[day] && !data.pendingDays?.[day];
  const hasObservation = !!data.observations?.[day];
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [confirm, setConfirm] = useState<string[]>();
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setError("");
    try { await action(); onClose(); } catch { setError("Could not save this change. Please try again."); } finally { setBusy(false); }
  };
  const [pregnancyConsent, setPregnancyConsent] = useState<{ dates: string[]; consent: string }>();
  const confirmForecast = (dates: string[]) => {
    if (!predicted) return;
    const eligible = dates.filter(date => !data.days[date] && !data.observations?.[date]);
    const target = pregnancyEndTarget(onboarding, data, eligible, predicted);
    if (target) { setPregnancyConsent({ dates, consent: target.consent }); return; }
    void run(() => confirmPredictions(dates, predicted));
  };
  const episode = predicted ? predictedEpisode(data, onboarding, today, day, predicted) : undefined;
  const removePrediction = (whole: boolean) => run(() => changeTrackingSettings(settings => ({
    predictionExclusions: addPredictionExclusion(settings, whole && episode
      ? { from: episode.cycleFrom, through: episode.cycleThrough } : { from: day, through: day, kind: predicted }),
  })));
  const actualEpisode = schedule.context.periods.find(p => p.support?.includes(day)) ?? schedule.context.ovulationAnchors.find(p => p.support?.includes(day));
  const recordedDates = actualEpisode?.support?.filter(d => data.days[d] && d <= today) ?? [day];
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
        <Text style={g.body}>Remove {confirm.length === 1 ? "this recorded marking" : "these recorded cycle markings"}? Mood, symptoms and notes will stay.</Text>
        <ActionButton disabled={busy} onPress={() => void run(() => removeCycleMark(confirm))}>Remove</ActionButton>
        <ActionButton variant="quiet" disabled={busy} onPress={() => setConfirm(undefined)}>Cancel</ActionButton>
      </> : <>
        {!!predicted && !logged && <>
          {day <= today && <ActionButton disabled={busy} onPress={() => confirmForecast([day])}>Confirm predicted day</ActionButton>}
          {day <= today && episode && episode.from !== episode.through && <ActionButton disabled={busy} onPress={() => confirmForecast(rangeDates(episode.from, episode.through < today ? episode.through : today))}>Confirm estimated period to date</ActionButton>}
          <ActionButton disabled={busy} onPress={() => void removePrediction(false)}>Remove predicted day</ActionButton>
          <ActionButton disabled={busy} onPress={() => void removePrediction(true)}>Remove predicted cycle</ActionButton>
        </>}
        {(logged || hasObservation) && day <= today && <>
          <ActionButton disabled={busy} onPress={() => setConfirm([day])}>Remove logged day</ActionButton>
          {recordedDates.length > 1 && <ActionButton disabled={busy} onPress={() => setConfirm(recordedDates)}>Remove logged cycle marking</ActionButton>}
        </>}
        <ActionButton variant="quiet" disabled={busy} onPress={onEdit}>{day <= today ? "Open day" : "View day"}</ActionButton>
      </>}
      {pregnancyConsent && predicted && <DecisionDialog title="End pregnancy tracking?"
        message="Saving this period will end pregnancy tracking."
        confirmLabel="Save period and end tracking" onCancel={() => setPregnancyConsent(undefined)}
        onConfirm={() => {
          const { dates, consent } = pregnancyConsent;
          setPregnancyConsent(undefined);
          void run(() => confirmPredictions(dates, predicted, consent));
        }} />}
      {!!error && <Text style={g.errorText}>{error}</Text>}
      </ScrollView>
    </View>
  </HistoryModal>;
}
