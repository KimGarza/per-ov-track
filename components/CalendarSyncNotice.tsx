import { Pressable, View } from "react-native";
import { parseDate } from "@/utils/cycle";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

type Props = {
  keys: string[];
  onReviewDay: (day: string) => void;
  onReviewSettings: () => void;
};

export function CalendarSyncNotice({ keys, onReviewDay, onReviewSettings }: Props) {
  const { styles: g, theme } = useAppTheme();
  if (!keys.length) return null;
  const firstDay = keys.find(key => /^day:\d{4}-\d{2}-\d{2}$/.test(key))?.slice(4);
  const label = firstDay ? new Intl.DateTimeFormat(undefined, {
    month: "short", day: "numeric", year: "numeric",
  }).format(parseDate(firstDay)) : null;
  return (
    <View style={[g.card, { gap: theme.spacing.sm }]}>
      <Text accessibilityLiveRegion="polite" style={g.body}>
        {keys.length === 1 ? "One calendar change is saved on this device only." : `${keys.length} calendar changes are saved on this device only.`}
        {" Review and edit the affected entry, then save it again to sync."}
      </Text>
      {firstDay && (
        <Pressable accessibilityRole="button" onPress={() => onReviewDay(firstDay)} style={g.outlineButton}>
          <Text style={g.label}>Review {label}</Text>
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
