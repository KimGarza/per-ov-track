import { View } from "react-native";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { useCycleData } from "./CycleDataProvider";
import { useToday } from "./useToday";
import { DropMarker, FlowerMarker } from "./CycleMarkers";
import { analyzeCycles } from "@/utils/cycleInsights";
import { cycleTimeline } from "@/utils/cycleModel";
import { daysBetween, parseDate } from "@/utils/cycle";

export function InsightsContent() {
  const { theme, styles: g } = useAppTheme();
  const { data, ready, onboarding } = useCycleData();
  const today = useToday();
  const stats = analyzeCycles(data, today, onboarding);
  const month = parseDate(today);
  const next = cycleTimeline(data, onboarding, today, month).nextPeriodStart;
  const ovulation = Array.from({ length: Math.ceil(onboarding.cycleLength / 28) + 2 }, (_, offset) =>
    cycleTimeline(data, onboarding, today, new Date(month.getFullYear(), month.getMonth() + offset, 1)).predicted)
    .flatMap(predicted => Object.keys(predicted).filter(day => predicted[day] === "ovulation" && day > today)).sort()[0];
  if (!ready) return <Text style={g.body}>Loading cycle insights…</Text>;
  return <View style={g.stack}>
    {([{ date: next, name: "period" }, { date: ovulation, name: "ovulation" }] as const).map(({ date, name }) => {
      if (!date) return null;
      const days = daysBetween(today, date);
      const label = parseDate(date).toLocaleDateString(undefined, { month: "long", day: "numeric" });
      return <View key={name} style={[g.card, { alignItems: "center", backgroundColor: name === "period" ? theme.colors.roseWash : theme.colors.calendarSurface }]}>
        <View style={{ flexDirection: "row", gap: theme.spacing.xs, alignItems: "center" }}>
          {name === "ovulation" && <FlowerMarker color={theme.colors.olive} size={32} outlined />}
          <Text style={[g.heading, { fontSize: 38 }]}>{days} {days === 1 ? "day" : "days"}</Text>
          {name === "period" && <DropMarker color="transparent" outline={theme.colors.rose} size={34} />}
        </View>
        <Text style={g.body}>Until your estimated {name}</Text>
        <Text style={g.label}>{label}</Text>
      </View>;
    })}
    <View style={[g.card, g.stack]}>
      <Text style={g.heading}>Your cycles</Text>
      {stats.intervals.length > 0
        ? stats.intervals.slice(-6).reverse().map(({ start, nextStart, days }) => <Text key={start} style={g.body}>{start} – {nextStart} · {days} days between logged starts</Text>)
        : <Text style={g.caption}>Log period starts to see the time between them.</Text>}
      {stats.observedPeriodLength !== null && <Text style={g.body}>Typical logged period: {stats.observedPeriodLength} days</Text>}
      {stats.variabilityDays !== null && <Text style={g.body}>Recent cycle lengths vary by {stats.variabilityDays} days.</Text>}
      <Text style={g.caption}>Gaps in logging can affect these totals. Estimates do not confirm ovulation.</Text>
    </View>
    <View style={[g.card, g.stack]}>
      <Text style={g.sectionHeading}>Cycle phases</Text>
      <Text style={g.body}>Menstruation · Bleeding at the start of a cycle.</Text>
      <Text style={g.body}>Follicular · The part of the cycle leading up to ovulation.</Text>
      <Text style={g.body}>Ovulation · An ovary releases an egg.</Text>
      <Text style={g.body}>Luteal · The part of the cycle after ovulation.</Text>
      <Text style={g.caption}>Tip: Record period starts and ends as they happen to build a clearer picture of your own pattern.</Text>
    </View>
  </View>;
}
