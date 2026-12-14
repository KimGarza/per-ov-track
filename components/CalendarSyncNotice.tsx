import { useState } from "react";
import { Pressable, View } from "react-native";
import { parseDate } from "@/utils/cycle";
import type { CalendarReviewKind } from "@/src/services/sync/engine";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

type Props = {
  keys: string[];
  dates: { date: string; editors: CalendarReviewKind[] }[];
  onReview: (date: string, editor: CalendarReviewKind) => void;
  onReviewSettings: () => void;
};

const labels: Record<CalendarReviewKind, string> = {
  "check-in": "Check-in",
  journal: "Journal",
  reflection: "Reflection",
};
const pageSize = 6;

export function CalendarSyncNotice({ keys, dates, onReview, onReviewSettings }: Props) {
  const { styles: g, theme } = useAppTheme();
  const [limit, setLimit] = useState(pageSize);
  if (!keys.length) return null;
  const formatter = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });
  return (
    <View style={[g.card, { gap: theme.spacing.sm }]}>
      <Text accessibilityLiveRegion="polite" style={g.body}>
        {keys.length === 1 ? "One calendar change is saved on this device only." : `${keys.length} calendar changes are saved on this device only.`}
        {" Review the affected entries and save your corrections to sync."}
      </Text>
      {dates.slice(0, limit).map(({ date, editors }) => {
        let label = date;
        try { label = formatter.format(parseDate(date)); } catch { /* Keep the stored date visible. */ }
        return (
          <View key={date} style={{ gap: theme.spacing.xs }}>
            <Text style={g.label}>{label}</Text>
            <View style={[g.row, { flexWrap: "wrap" }]}>
              {editors.map(editor => (
                <Pressable key={editor} accessibilityRole="button" accessibilityLabel={`Review ${labels[editor]} for ${label}`}
                  onPress={() => onReview(date, editor)} style={[g.outlineButton, { paddingHorizontal: theme.spacing.md }]}>
                  <Text style={g.label}>{labels[editor]}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        );
      })}
      {dates.length > limit && (
        <Pressable accessibilityRole="button" onPress={() => setLimit(current => current + pageSize)} style={g.outlineButton}>
          <Text style={g.label}>Show more affected dates</Text>
        </Pressable>
      )}
      {keys.includes("settings") && (
        <Pressable accessibilityRole="button" onPress={onReviewSettings} style={g.outlineButton}>
          <Text style={g.label}>Review cycle settings</Text>
        </Pressable>
      )}
    </View>
  );
}
