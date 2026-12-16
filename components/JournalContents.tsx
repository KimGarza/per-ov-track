import { Pressable, StyleSheet, TextInput, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { Text } from "@/components/Themed";
import { dateLabel, type ContentsEntry } from "@/utils/journalContents";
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

export function JournalContents({ items, rowsPerSheet, disabled, query, onSearch, onToday, onChoose }: {
  items: ContentsEntry[];
  rowsPerSheet: number;
  disabled: boolean;
  query: string;
  onSearch: (query: string) => void;
  onToday: () => void;
  onChoose: (item: ContentsEntry) => void;
}) {
  const sheet = (right: boolean, start: number) =>
    <View style={[s.sheet, right ? s.right : s.left]}>
      {right ? <Pressable accessibilityRole="button" disabled={disabled} onPress={onToday} style={s.heading}>
        <Text numberOfLines={1} style={s.paper}>Open today’s pages</Text>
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
          <Text accessibilityRole="header" style={[s.heading, s.paper]}>Contents</Text>
        </>}
      {!right && !items.length && !!query.trim() && <Text style={s.paper}>No matching entries</Text>}
      {items.slice(start, start + rowsPerSheet).map(item =>
        <Pressable key={item.day + ":" + item.number} accessibilityRole="button" disabled={disabled}
          onPress={() => onChoose(item)} style={s.item}>
          <Text numberOfLines={1} style={s.paper}>{item.number}. {dateLabel(item.day, true)}</Text>
          {!!item.title && <Text numberOfLines={1} style={s.title}>{item.title}</Text>}
        </Pressable>)}
    </View>;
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
  heading: { minHeight: 28, justifyContent: "center" },
  item: { minHeight: 39, justifyContent: "center" },
  paper: { fontFamily: "Kalam", color: "#3A2023", fontSize: 14 },
  title: { fontFamily: "Kalam", color: "#644A3D", fontSize: 12 },
});
