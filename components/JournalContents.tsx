import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "@/components/Themed";
import { dateLabel, modifiedDateLabel, type ContentsEntry } from "@/utils/journalContents";
import { useAppTheme } from "./ThemeProvider";

export function JournalContentsControls({ page, count, disabled, onPage }: {
  page: number;
  count: number;
  disabled: boolean;
  onPage: (page: number) => void;
}) {
  const { theme, styles: g } = useAppTheme();
  const color = theme.colors.onBackground;
  const text = [g.caption, { color }];
  if (count <= 1) return null;
  return <View style={s.pagination}>
      <Pressable accessibilityRole="button" accessibilityLabel="Previous Contents spread" disabled={disabled || page === 0}
        onPress={() => onPage(page - 1)} style={[s.control, page === 0 && s.dim]}>
        <Text style={text}>Previous</Text>
      </Pressable>
      <Text accessibilityLiveRegion="polite" style={text}>{page + 1} / {count}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Next Contents spread" disabled={disabled || page === count - 1}
        onPress={() => onPage(page + 1)} style={[s.control, page === count - 1 && s.dim]}>
        <Text style={text}>Next</Text>
      </Pressable>
  </View>;
}

export function JournalContents({ items, rowsPerSheet, disabled, onToday, onChoose }: {
  items: ContentsEntry[];
  rowsPerSheet: number;
  disabled: boolean;
  onToday: () => void;
  onChoose: (item: ContentsEntry) => void;
}) {
  const sheet = (right: boolean, start: number) =>
    <ScrollView nestedScrollEnabled style={[s.sheet, right ? s.right : s.left]}>
      {right ? <Pressable accessibilityRole="button" disabled={disabled} onPress={onToday}
        style={({ pressed }) => [s.today, pressed && s.pressed]}>
        <Text style={s.todayLabel}>Open today’s pages</Text>
      </Pressable>
        : <Text accessibilityRole="header" style={s.heading}>Contents</Text>}
      {items.slice(start, start + rowsPerSheet).map(item =>
        <Pressable key={item.day + ":" + item.number} accessibilityRole="button" disabled={disabled}
          onPress={() => onChoose(item)} style={s.item}>
          <View style={s.itemDates}>
            <Text style={s.paper}>{item.bookNumber ? `${item.bookNumber}. ` : ""}{dateLabel(item.day, true)}</Text>
            {item.modifiedAt && <Text style={s.title}>Modified {modifiedDateLabel(item.modifiedAt)}</Text>}
          </View>
          {!!item.title && <Text numberOfLines={1} style={s.title}>{item.title}</Text>}
        </Pressable>)}
    </ScrollView>;
  return <>{sheet(false, 0)}{sheet(true, rowsPerSheet)}</>;
}

const s = StyleSheet.create({
  pagination: { flexDirection: "row", justifyContent: "flex-end", alignItems: "center", gap: 4, flexWrap: "wrap" },
  control: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  dim: { opacity: 0.45 },
  sheet: { position: "absolute", top: "13%", bottom: "14%", width: "36%", overflow: "hidden" },
  left: { left: "11%" },
  right: { right: "11%" },
  heading: { fontFamily: "Kalam", color: "#3A2023", fontSize: 23, minHeight: 47, paddingTop: 5 },
  today: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center", paddingHorizontal: 7, paddingVertical: 3,
    marginBottom: 3, borderWidth: StyleSheet.hairlineWidth, borderColor: "#AD625B70", backgroundColor: "#AD625B22", borderRadius: 12 },
  todayLabel: { textAlign: "center", fontFamily: "Kalam", color: "#713D43", fontSize: 17 },
  pressed: { opacity: 0.7 },
  item: { minHeight: 44, justifyContent: "center", paddingVertical: 2 },
  itemDates: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 5 },
  paper: { fontFamily: "Kalam", color: "#3A2023", fontSize: 14 },
  title: { fontFamily: "Kalam", color: "#644A3D", fontSize: 12 },
});
