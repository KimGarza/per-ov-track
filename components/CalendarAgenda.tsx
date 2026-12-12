import { Pressable, View } from "react-native";
import { addDays, dateKey, daysBetween, otherSymptoms, parseDate, type CycleData } from "@/utils/cycle";
import { cycleTimeline, cycleViewRange } from "@/utils/cycleModel";
import type { CycleOnboarding } from "@/utils/onboarding";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

export function CalendarAgenda({ mode, focus, today, data, settings, onSelect, onNavigate }: {
  mode: "cycle" | "agenda";
  focus: Date;
  today: string;
  data: CycleData;
  settings: CycleOnboarding;
  onSelect: (day: string) => void;
  onNavigate: (day: Date) => void;
}) {
  const { theme, styles: g } = useAppTheme();
  const monthStart = dateKey(new Date(focus.getFullYear(), focus.getMonth(), 1));
  const monthEnd = dateKey(new Date(focus.getFullYear(), focus.getMonth() + 1, 0));
  const cycle = mode === "cycle" ? cycleViewRange(data, settings, today, focus) : null;
  const { previous, next, expected, estimatedStart } = cycle ?? {};
  const from = mode === "cycle" ? cycle?.start : monthStart;
  const through = mode === "cycle" ? cycle?.through : monthEnd;
  const forecastSettings = cycle?.forecastSettings ?? settings;
  const cycleNavigation = mode === "cycle" && (
    <View style={g.tagRow}>
      {previous && <Pressable accessibilityRole="button" style={g.tag} onPress={() => onNavigate(parseDate(previous))}><Text style={g.tagText}>‹ Previous cycle</Text></Pressable>}
      {next && <Pressable accessibilityRole="button" style={g.tag} onPress={() => onNavigate(parseDate(next))}><Text style={g.tagText}>Next cycle ›</Text></Pressable>}
    </View>
  );
  if (!from || !through || through < from)
    return <View style={g.stack}>
      {cycleNavigation}
      <Text style={g.caption}>No cycle or check-in is available for this date yet.</Text>
    </View>;

  const timelines = new Map<string, ReturnType<typeof cycleTimeline>>();
  const days = Array.from({ length: daysBetween(from, through) + 1 }, (_, i) => addDays(from, i));
  return <View>
    {cycleNavigation}
    {mode === "cycle" && <Text style={g.caption}>{from} – {through}{expected ? " · estimated end" : ""}</Text>}
    {estimatedStart && <Text style={g.caption}>Starts at your first log. Your period start is still unknown.</Text>}
    {days.map((day) => {
      const monthKey = day.slice(0, 7);
      let timeline = timelines.get(monthKey);
      if (!timeline) {
        timeline = cycleTimeline(data, forecastSettings, today, parseDate(day));
        timelines.set(monthKey, timeline);
      }
      const entry = data.journal[day];
      const observation = data.observations?.[day];
      const { bleeding, discharge } = otherSymptoms(observation);
      const marking = data.days[day];
      const predicted = timeline.predicted[day];
      const lines = [
        marking && `${data.pendingDays?.[day] ? "Planned" : "Logged"} · ${marking === "menstrual" ? "bleeding" : "ovulation"}`,
        predicted && `Estimated · ${predicted === "menstrual" ? "period" : "ovulation"}`,
        bleeding && "Observed · bleeding",
        discharge && `Observed · ${discharge}`,
        observation?.kind === "other" && observation.detail === "unsure" && "Observed · unsure",
        observation?.kind === "menstrual" && observation.flow && `Flow · ${observation.flow}`,
        observation?.kind === "ovulation" && observation.mucus && `Cervical mucus · ${observation.mucus}`,
        entry?.mood && `Mood · ${entry.mood}`,
        entry?.symptoms && `Symptoms · ${entry.symptoms}`,
        entry?.notes && `Notes · ${entry.notes}`,
        data.diary?.[day] && `Journal · ${data.diary[day]}`,
      ].filter(Boolean);
      const date = parseDate(day);
      const isToday = day === today;
      return <Pressable
        key={day}
        accessibilityRole="button"
        accessibilityLabel={date.toDateString() + (isToday ? " · Today" : "") + " · " + (lines.join(", ") || "No entries")}
        onPress={() => onSelect(day)}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          paddingVertical: theme.spacing.md,
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.border,
          backgroundColor: isToday || pressed ? theme.colors.roseWash : "transparent",
        })}
      >
        <View style={{ width: 66, alignItems: "center", borderRightWidth: 1, borderRightColor: theme.colors.border }}>
          <Text style={g.eyebrow}>{date.toLocaleDateString(undefined, { weekday: "short" })}</Text>
          <Text style={[g.heading, { fontSize: 32, lineHeight: 36 }]}>{date.getDate()}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0, paddingHorizontal: theme.spacing.md }}>
          {isToday && <Text style={g.label}>Today</Text>}
          {lines.length ? lines.map((line, i) => <Text key={i} style={g.body}>{line}</Text>) : <Text style={g.caption}>No entries</Text>}
        </View>
      </Pressable>;
    })}
  </View>;
}
