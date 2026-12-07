import { Pressable, View } from "react-native";
import { addDays, dateKey, daysBetween, otherSymptoms, parseDate, type CycleData } from "@/utils/cycle";
import { cycleContext, cycleTimeline } from "@/utils/cycleModel";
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
  const { starts } = cycleContext(data, settings, today);
  const { projectedStarts } = cycleTimeline(data, settings, today, focus);
  const key = dateKey(focus);
  const boundaries = [...new Set([...starts, ...projectedStarts.filter((date) => date > today)])].sort();
  const start = boundaries.filter((day) => day <= key).at(-1);
  const previous = start && boundaries.filter((day) => day < start).at(-1);
  const next = start && boundaries.find((day) => day > start);
  const expected = !!next && !starts.includes(next);
  const from = mode === "cycle" ? start : monthStart;
  const through = mode === "cycle" ? next && addDays(next, -1) : monthEnd;
  const cycleNavigation = mode === "cycle" && (
    <View style={g.tagRow}>
      {previous && <Pressable accessibilityRole="button" style={g.tag} onPress={() => onNavigate(parseDate(previous))}><Text style={g.tagText}>‹ Previous cycle</Text></Pressable>}
      {next && <Pressable accessibilityRole="button" style={g.tag} onPress={() => onNavigate(parseDate(next))}><Text style={g.tagText}>Next cycle ›</Text></Pressable>}
    </View>
  );
  if (!from || !through || through < from || (mode === "cycle" && (key > through || daysBetween(from, through) > 120)))
    return <View style={g.stack}>
      {cycleNavigation}
      <Text style={g.caption}>A full cycle isn’t available for this date. Choose a date within a cycle with a known period start and an end or end estimate.</Text>
    </View>;

  const timelines = new Map<string, ReturnType<typeof cycleTimeline>>();
  const days = Array.from({ length: daysBetween(from, through) + 1 }, (_, i) => addDays(from, i));
  return <View>
    {cycleNavigation}
    {mode === "cycle" && <Text style={g.caption}>{from} – {through}{expected ? " · estimated end" : ""}</Text>}
    {days.map((day) => {
      const monthKey = day.slice(0, 7);
      let timeline = timelines.get(monthKey);
      if (!timeline) {
        timeline = cycleTimeline(data, settings, today, parseDate(day));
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
