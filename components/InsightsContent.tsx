import { View } from "react-native";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { useCycleData } from "./CycleDataProvider";
import { useToday } from "./useToday";
import { BibleGuidance } from "./BibleGuidance";
import { analyzeCycles } from "@/utils/cycleInsights";
import { cycleTimeline } from "@/utils/cycleModel";
import { daysBetween, parseDate } from "@/utils/cycle";

export function InsightsContent() {
  const { styles: g } = useAppTheme();
  const { data, ready, onboarding } = useCycleData();
  const today = useToday();
  const stats = analyzeCycles(data, today, onboarding);
  const next = cycleTimeline(data, onboarding, today, parseDate(today)).nextPeriodStart;
  if (!ready) return <Text style={g.body}>Loading cycle insights…</Text>;
  return <View style={g.stack}>
    <View style={[g.card, g.stack]}>
      <Text style={g.heading}>Your cycles</Text>
      {next && <Text style={g.body}>Estimated next period in {daysBetween(today, next)} days · {next}</Text>}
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
    <BibleGuidance />
  </View>;
}
