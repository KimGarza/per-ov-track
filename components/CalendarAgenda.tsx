import { PregnancyCalendarMarker } from "./PregnancyCalendarMarker";
import { pregnancyMarkerLabel, type PregnancyMarker } from "@/utils/pregnancyCalendar";
import { Pressable, View } from "react-native";
import type { ReactNode } from "react";
import { SymbolView } from "expo-symbols";
import { addDays, dateKey, daysBetween, otherSymptoms, parseDate, type CycleData } from "@/utils/cycle";
import { effectiveTrackingSettings } from "@/utils/cycleAnchors";
import { cycleTimeline, cycleSchedule, cycleViewRange, monthHasCycleData } from "@/utils/cycleModel";
import type { CycleOnboarding } from "@/utils/onboarding";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { bleedingColor, botanicalPeriodColor, DropMarker, FlowerMarker } from "./CycleMarkers";
import { pregnancyReportForDay, pregnancyReportLabels } from "@/utils/onboarding";
import { FlowerMood } from "./EntryControls";

export function CalendarAgenda({ mode, focus, today, data, settings, onSelect, onLongSelect, pregnancyMarkers = {}, schedule = cycleSchedule(data, settings, today) }: {
  mode: "cycle" | "agenda";
  focus: Date;
  today: string;
  data: CycleData;
  settings: CycleOnboarding;
  onSelect: (day: string) => void;
  onLongSelect?: (day: string, x: number, y: number) => void;
  pregnancyMarkers?: Record<string, PregnancyMarker[]>;
  schedule?: ReturnType<typeof cycleSchedule>;
}) {
  const { theme, name, styles: g } = useAppTheme();
  const c = theme.colors;
  const monthStart = dateKey(new Date(focus.getFullYear(), focus.getMonth(), 1));
  const monthEnd = dateKey(new Date(focus.getFullYear(), focus.getMonth() + 1, 0));
  const cycle = mode === "cycle" ? cycleViewRange(data, settings, today, focus, schedule) : null;
  const paused = mode === "cycle" && !cycle
    ? effectiveTrackingSettings(data, settings, today).trackingPauses?.find(p => !p.through && p.from <= today)
    : undefined;
  const from = mode === "cycle" ? cycle?.start ?? paused?.from : monthStart;
  const through = mode === "cycle" ? cycle?.through ?? (paused ? today : undefined) : monthEnd;
  if (!from || !through || through < from)
    return <Text style={[g.caption, { fontStyle: "italic", textAlign: "center" }]}>No logged cycles</Text>;

  const timelines = new Map<string, ReturnType<typeof cycleTimeline>>();
  // In exceptional multi-year gaps with predictions disabled, show recorded
  // dates and range endpoints rather than mounting thousands of blank rows.
  const recordedDays = Object.keys({ ...data.days, ...data.observations, ...data.journal, ...settings.pregnancyReports, ...pregnancyMarkers });
  const days = paused
    ? [...new Set([...recordedDays, today])].filter(day => day >= from && day <= through).sort()
    : daysBetween(from, through) <= 366
    ? Array.from({ length: daysBetween(from, through) + 1 }, (_, i) => addDays(from, i))
    : [...new Set([from, through, ...recordedDays])]
        .filter(day => day >= from && day <= through).sort();
  return <View>
    {(mode === "agenda" && !monthHasCycleData(data, schedule, focus) || !!cycle?.estimatedStart) &&
      <Text style={[g.caption, { fontStyle: "italic", textAlign: "center" }]}>No logged cycles</Text>}
    {days.map((day) => {
      const monthKey = day.slice(0, 7);
      let timeline = timelines.get(monthKey);
      if (!timeline) {
        timeline = cycleTimeline(data, settings, today, parseDate(day), schedule);
        timelines.set(monthKey, timeline);
      }
      const entry = data.journal[day], observation = data.observations?.[day];
      const { bleeding, discharge } = otherSymptoms(observation);
      const marking = data.days[day], predicted = timeline.predicted[day];
      const lines: { text: string; icon?: ReactNode }[] = [];
      const size = 15;
      const label = data.pendingDays?.[day] || day > today ? "Planned" : "Logged";
      const confirmedStart = schedule.context.periods.find(p => p.day === day);
      const flow = observation?.kind === "menstrual" ? observation.flow : undefined;
      const amount = ({ spotting: 1, light: 2, normal: 3, heavy: 4 } as const)[flow ?? "normal"];
      const dropColor = amount === 1 && c.calendarSpotting ? c.calendarSpotting
        : name === "grace" || name === "sanctuary" ? botanicalPeriodColor(c.calendarPeriod, amount)
        : bleedingColor(amount, c.calendarPeriod);
      if (confirmedStart) lines.push({ text: confirmedStart.inferred ? "Estimated menstrual start" : "Menstrual start" });
      if (marking === "menstrual") lines.push({ text: label + " · " + (flow === "spotting" ? "Spotting" : flow ? flow[0].toUpperCase() + flow.slice(1) + " bleeding" : "Bleeding"), icon: <DropMarker size={size} color={dropColor}/> });
      if (marking === "ovulation") lines.push({ text: label + " · Ovulation", icon: <FlowerMarker size={size} color={c.calendarFertile} innerOutline={observation?.kind === "ovulation" && observation.mucus === "stretchy" ? c.fertileMucusOutline : undefined}/> });
      if (predicted) lines.push({ text: "Estimated · " + (predicted === "menstrual" ? "Period" : "Ovulation"),
        icon: predicted === "menstrual" ? <DropMarker size={size} color={c.predictedPeriod} outline={c.predictedPeriodOutline}/> : <FlowerMarker size={size} color={c.calendarFertile} outlined/> });
      if (bleeding) lines.push({ text: "Observed · " + (bleeding === 1 ? "Spotting" : "Bleeding"), icon: <DropMarker size={size} color={bleedingColor(bleeding, c.calendarPeriod)}/> });
      if (discharge) lines.push({ text: "Observed · " + discharge });
      if (observation?.kind === "other" && observation.detail === "unsure") lines.push({ text: "Observed · Unsure" });
      if (observation?.kind === "ovulation" && observation.mucus) lines.push({ text: "Cervical mucus · " + observation.mucus });
      if (entry?.mood) lines.push({ text: "Mood · " + entry.mood, icon: <FlowerMood mood={entry.mood} selected inlineSize={17}/> });
      if (entry?.symptoms) lines.push({ text: "Symptoms · " + entry.symptoms });
      if (entry?.notes) lines.push({ text: "Notes · " + entry.notes, icon: <SymbolView name={{ ios: "note.text", android: "event_note", web: "event_note" }} size={size} tintColor={c.text}/> });
      for (const mark of pregnancyMarkers[day] ?? []) {
        if (mark === "missed" && (day > today || data.days[day] && !data.pendingDays?.[day])) continue;
        lines.push({ text: pregnancyMarkerLabel[mark],
        icon: <PregnancyCalendarMarker mark={mark} size={size} color={c.text} /> });
      }
      for (const label of pregnancyReportLabels(pregnancyReportForDay(settings, day))) if (!label.startsWith("Test ·")) lines.push({ text: label });
      const date = parseDate(day), isToday = day === today;
      return <Pressable key={day} accessibilityRole="button"
        accessibilityLabel={[date.toDateString(), isToday && "Today", ...lines.map(line => line.text)].filter(Boolean).join(", ")}
        onPress={() => onSelect(day)}
        onLongPress={onLongSelect && (marking || predicted || observation) ? e => onLongSelect(day, e.nativeEvent.pageX, e.nativeEvent.pageY) : undefined}
        style={({ pressed }) => ({
          flexDirection: "row", alignItems: "center", paddingVertical: theme.spacing.md,
          borderBottomWidth: 1, borderBottomColor: c.agendaDayDivider,
          backgroundColor: isToday || pressed ? c.roseWash : "transparent",
        })}>
        <View style={{ width: 66, alignItems: "center", borderRightWidth: 1, borderRightColor: c.agendaDayDivider }}>
          <Text style={g.eyebrow}>{date.toLocaleDateString(undefined, { weekday: "short" })}</Text>
          <Text style={[g.heading, { fontSize: 32, lineHeight: 36 }]}>{date.getDate()}</Text>
        </View>
        <View style={{ flexGrow: 1, flexBasis: 0, minWidth: 0, paddingHorizontal: theme.spacing.md }}>
          {isToday && <Text style={g.label}>Today</Text>}
          {lines.map((line, i) => <View key={i} style={{ flexDirection: "row", alignItems: "center",
            gap: theme.spacing.xs, borderBottomWidth: i < lines.length - 1 ? 1 : 0,
            borderBottomColor: c.agendaEntryDivider }}>
            {line.icon}
            <Text style={[g.body, { flexShrink: 1 }]}>{line.text}</Text>
          </View>)}
        </View>
      </Pressable>;
    })}
  </View>;
}
