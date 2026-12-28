import { View } from "react-native";
import { parseDate } from "@/utils/cycle";
import { pregnancyReportForDay, pregnancyTestTypes, reportLateDays, reportVisibleOnDay, type CycleOnboarding } from "@/utils/onboarding";
import { pregnancyStatusForDay } from "@/utils/pregnancyEdits";
import { FormSectionHeading } from "./EntryControls";
import { PregnancyIcon, PregnancyTestIcon } from "./PregnancyIcons";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

export function dayPregnancySummary(settings: CycleOnboarding, day: string) {
  const pregnancyReport = pregnancyReportForDay(settings, day);
  const status = pregnancyStatusForDay(settings, day);
  const confirmed = status?.event.status === "pregnant";
  const active = Object.entries(settings.pregnancyReports ?? {}).find(([, report]) => !report.resolved && reportVisibleOnDay(report, day));
  const carriedLate = active && reportLateDays(active[1], active[0]).filter(date => date <= day).sort().at(-1);
  const lateDay = pregnancyReport?.lateDays?.includes(day) ? day : carriedLate;
  const source = confirmed ? settings.pregnancyReports?.[status.key] : lateDay === day && pregnancyReport ? pregnancyReport : active?.[1];
  const contextDay = confirmed && source
    ? reportLateDays(source, status.key).filter(date => date <= status.event.day).sort().at(-1) : lateDay;
  const expected = (contextDay && source?.expectedPeriodsByDay?.[contextDay]) || source?.expectedPeriod;
  const lastStart = (contextDay && source?.lastMenstrualStartsByDay?.[contextDay]?.day) || status?.details?.lastPeriod;
  const tests = pregnancyReport?.tests ?? [];
  return {
    pregnancyReport, status, confirmed, lateDay, expected, lastStart, tests,
    hasDatedPregnancyContent: lateDay === day || status?.event.day === day || tests.length > 0,
    hasPregnancyContent: !!lateDay || !!status || tests.length > 0,
  };
}

const formatted = (value: string) => parseDate(value).toLocaleDateString();
const statusLabels = {
  pregnant: "Pregnancy status: Pregnant", unsure: "Pregnancy status: Undetermined",
  notPregnant: "Pregnancy status: Not pregnant", ended: "Pregnancy loss recorded", birth: "Birth recorded",
};
const resultLabels = { positive: "Positive test", negative: "Negative test", unclear: "Unclear / invalid test" };

export function DayPregnancySummary({ summary, compact = false }: { summary: ReturnType<typeof dayPregnancySummary>; compact?: boolean }) {
  const { theme, styles: g } = useAppTheme();
  const { status, lateDay, confirmed, expected, lastStart, tests } = summary;
  if (compact) {
    const short = (day: string) => parseDate(day).toLocaleDateString(undefined, { month: "short", day: "numeric" });
    const detail = [
      confirmed ? "I’m pregnant" : lateDay ? "I’m late" : status ? statusLabels[status.event.status] : undefined,
      expected && "Missed " + short(expected),
      lastStart && "Last period " + short(lastStart),
    ].filter(Boolean).join(" · ");
    return detail ? <Text style={[g.caption, { textAlign: "center", marginTop: theme.spacing.sm }]}>{detail}</Text> : null;
  }
  const dates = [
    { label: "Missed expected period", value: expected },
    { label: "Last menstrual start", value: lastStart },
  ];
  return <View style={{ gap: 7 }}>
    <FormSectionHeading title="Possible pregnancy / Missed period" />
    {status && <View style={[g.tagRow, { alignItems: "center", justifyContent: "center" }]}>
      {confirmed && <PregnancyIcon color={theme.colors.text} size={20} />}
      <Text style={[g.tagText, { fontStyle: "italic" }]}>{statusLabels[status.event.status]}</Text>
    </View>}
    {lateDay && !confirmed && <Text style={[g.tagText, { textAlign: "center", fontSize: 16 }]}>I’m late</Text>}
    {(confirmed || lateDay) && <View style={[g.tagRow, { justifyContent: "center" }]}>
      {dates.map(({ label, value }) => <Text key={label} style={g.tagText}>
        {label} <Text style={!value ? { fontStyle: "italic" } : undefined}>{value ? formatted(value) : "— Undefined"}</Text>
      </Text>)}
      {confirmed && status?.details?.conception && <Text style={g.tagText}>Conception {formatted(status.details.conception)}</Text>}
      {confirmed && status?.details?.dueDate && <Text style={g.tagText}>Estimated delivery {formatted(status.details.dueDate)}</Text>}
    </View>}
    {tests.map((test, index) => <View key={test.id ?? index} style={[g.row, { alignItems: "center" }]}>
      <PregnancyTestIcon size={21} />
      <Text style={[g.tagText, { width: 142, maxWidth: "56%" }]}>{resultLabels[test.result]}</Text>
      {!!test.type && <Text style={[g.tagText, { flexShrink: 1 }]}>{pregnancyTestTypes[test.type]}</Text>}
    </View>)}
  </View>;
}
