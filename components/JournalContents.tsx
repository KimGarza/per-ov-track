import { letteringStyle } from "./JournalLettering";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { Text } from "@/components/Themed";
import { dateLabel, modifiedDateLabel, type ContentsEntry } from "@/utils/journalContents";
import { useAppTheme } from "./ThemeProvider";

export function JournalContentsPagination({ page, count, disabled, onPage }: {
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

export function JournalContents({ items, rowsPerSheet, disabled, query, selected, onSelectFormat, onSearch, onToday, onChoose }: {
  items: ContentsEntry[];
  rowsPerSheet: number;
  disabled: boolean;
  query: string;
  selected?: string;
  onSelectFormat: (item: ContentsEntry) => void;
  onSearch: (query: string) => void;
  onToday: () => void;
  onChoose: (item: ContentsEntry) => void;
}) {
  const sheet = (right: boolean, start: number) =>
    <ScrollView nestedScrollEnabled keyboardShouldPersistTaps="handled" style={[s.sheet, right ? s.right : s.left]}>
      {right ? <Pressable accessibilityRole="button" disabled={disabled} onPress={onToday} style={({ pressed }) => [s.today, pressed && s.pressed]}>
        <Text style={s.todayLabel}>Open today’s pages</Text>
      </Pressable>
        : <>
          <View style={s.search}>
            <Svg width={14} height={14} viewBox="0 0 16 16" accessible={false}>
              <Circle cx={6.5} cy={6.5} r={4.2} fill="none" stroke="#79544A" strokeWidth={1.4} />
              <Path d="m9.7 9.7 3.6 3.6" stroke="#79544A" strokeWidth={1.4} strokeLinecap="round" />
            </Svg>
            <TextInput testID="journal-paper-input" accessibilityLabel="Find journal date or page" value={query}
              onChangeText={onSearch} editable={!disabled} autoCapitalize="none" autoCorrect={false} maxLength={80}
              underlineColorAndroid="transparent" placeholder="Find a date or page"
              placeholderTextColor="#79544A" style={s.searchInput} />
          </View>
          <Text accessibilityRole="header" style={[s.paper, s.heading]}>Contents</Text>
        </>}
      {!right && !items.length && !!query.trim() && <Text style={s.paper}>No matching entries</Text>}
      {items.slice(start, start + rowsPerSheet).map(item => {
        const key = item.day + ":" + item.number;
        const paint = item.contentsStyle ? letteringStyle(item.contentsStyle) : undefined;
        return <View key={key} style={s.entryRow}>
          <Pressable accessibilityRole="button" disabled={disabled} onPress={() => onChoose(item)} style={s.item}>
            <View style={s.itemDates}>
              <Text style={[s.paper, paint]}>{item.bookNumber ? `${item.bookNumber}. ` : ""}{dateLabel(item.day, true)}</Text>
              {item.modifiedAt && <Text style={s.title}>Modified {modifiedDateLabel(item.modifiedAt)}</Text>}
            </View>
            {!!item.title && <Text numberOfLines={1} style={[s.title, paint]}>{item.title}</Text>}
          </Pressable>
          {item.bookNumber !== undefined && <Pressable accessibilityRole="button"
            accessibilityLabel={`Format Contents entry for page ${item.bookNumber}`}
            accessibilityState={{ selected: selected === key, disabled }} disabled={disabled}
            onPress={() => onSelectFormat(item)} style={s.format}>
            <Text style={s.title}>{selected === key ? "✓" : "Aa"}</Text>
          </Pressable>}
        </View>;
      })}
    </ScrollView>;
  return <>{sheet(false, 0)}{sheet(true, rowsPerSheet)}</>;
}

const s = StyleSheet.create({
  search: { flexDirection: "row", alignItems: "center", gap: 5, minHeight: 32, marginBottom: 4,
    width: "100%", maxWidth: 260, paddingHorizontal: 7, borderWidth: 1, borderColor: "#A4897D", borderRadius: 6 },
  searchInput: { flex: 1, minWidth: 0, paddingVertical: 4, color: "#3A2023", fontSize: 12 },
  pagination: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 4 },
  control: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  dim: { opacity: 0.45 },
  sheet: { position: "absolute", top: "13%", bottom: "14%", width: "36%", overflow: "hidden" },
  left: { left: "11%" },
  right: { right: "11%" },
  heading: { minHeight: 36, fontSize: 23 },
  today: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center", paddingHorizontal: 7, paddingVertical: 3,
    marginBottom: 3, borderWidth: StyleSheet.hairlineWidth, borderColor: "#AD625B70", backgroundColor: "#AD625B22", borderRadius: 12 },
  todayLabel: { textAlign: "center", fontFamily: "Kalam", color: "#713D43", fontSize: 17 },
  pressed: { opacity: 0.7 },
  itemDates: { flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 5 },
  entryRow: { flexDirection: "row", alignItems: "center" },
  format: { minHeight: 44, minWidth: 33, alignItems: "center", justifyContent: "center" },
  item: { minHeight: 39, flex: 1, justifyContent: "center" },
  paper: { fontFamily: "Kalam", color: "#3A2023", fontSize: 14 },
  title: { fontFamily: "Kalam", color: "#644A3D", fontSize: 12 },
});
