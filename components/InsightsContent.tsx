import { View } from "react-native";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { useCycleData } from "./CycleDataProvider";
import { useToday } from "./useToday";
import { MoonDisc } from "./CalendarGrid";
import { DropMarker, FlowerMarker } from "./CycleMarkers";
import { analyzeCycles } from "@/utils/cycleInsights";
import { cycleSchedule, cycleTimeline } from "@/utils/cycleModel";
import { daysBetween, parseDate } from "@/utils/cycle";

export function InsightsContent() {
  const { theme, styles: g } = useAppTheme();
  const { data, ready, onboarding } = useCycleData();
  const today = useToday();
  const stats = analyzeCycles(data, today, onboarding);
  const month = parseDate(today);
  const schedule = cycleSchedule(data, onboarding, today);
  const next = cycleTimeline(data, onboarding, today, month, schedule).nextPeriodStart;
  const ovulation = !schedule.enabled ? undefined : Array.from({ length: Math.ceil(onboarding.cycleLength / 28) + 2 }, (_, offset) =>
    cycleTimeline(data, onboarding, today, new Date(month.getFullYear(), month.getMonth() + offset, 1), schedule).predicted)
    .flatMap(predicted => Object.keys(predicted).filter(day => predicted[day] === "ovulation" && day >= today)).sort()[0];
  if (!ready) return <Text style={g.body}>Loading cycle insights…</Text>;
  return <View style={g.stack}>
    {schedule.mode === "pending" && <Text style={g.caption}>Predictions paused while pregnancy status is uncertain.</Text>}
    {schedule.mode === "pregnancy" && <Text style={g.caption}>Pregnancy tracking · cycle predictions paused.</Text>}
    {schedule.mode === "postpartum" && <Text style={g.caption}>Postpartum tracking · cycle predictions paused.</Text>}
    {schedule.recoveryEstimate && <Text style={g.caption}>Tentative period return from {parseDate(schedule.recoveryEstimate).toLocaleDateString()} · timing may vary.</Text>}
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
      {([
        ["Menstruation", "Bleeding at the start of a cycle.", <DropMarker key="menstruation" color={theme.colors.calendarPeriod} size={22}/>],
        ["Follicular", "Begins with menstruation and continues until ovulation.", <View key="follicular" style={{ width: 19, height: 19, borderRadius: 12, borderWidth: 1, borderColor: theme.colors.calendarInk }}/>],
        ["Ovulation", "An ovary releases an egg.", <FlowerMarker key="ovulation" color={theme.colors.calendarFertile} size={22}/>],
        ["Luteal", "The part of the cycle after ovulation.", <View key="luteal" style={{ width: 22, height: 22 }}><MoonDisc progress={0.4} fill={theme.colors.calendarLuteal} border={theme.colors.calendarInk}/></View>],
      ] as const).map(([name, description, icon]) => <View key={name} style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
        {icon}<Text style={[g.body, { flex: 1 }]}>{name} · <Text style={{ fontStyle: "italic" }}>{description}</Text></Text>
      </View>)}
    </View>
  </View>;
}
