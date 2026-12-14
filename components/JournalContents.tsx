import { Pressable, StyleSheet, TextInput, View } from "react-native";
import { Text } from "@/components/Themed";
import { dateLabel, type ContentsEntry } from "@/utils/journalContents";
import { useAppTheme } from "./ThemeProvider";

export function JournalContentsControls({ query, page, count, disabled, onSearch, onPage }: {
  query: string;
  page: number;
  count: number;
  disabled: boolean;
  onSearch: (query: string) => void;
  onPage: (page: number) => void;
}) {
  const { theme } = useAppTheme();
  const color = theme.colors.onBackground;
  const text = [s.handwriting, { color }];
  return <View style={s.controls}>
    <TextInput testID="journal-paper-input" accessibilityLabel="Find journal date or page" value={query}
      onChangeText={onSearch} editable={!disabled} autoCapitalize="none" autoCorrect={false} maxLength={80}
      underlineColorAndroid="transparent" placeholder="Find a date or page"
      placeholderTextColor={theme.colors.mutedOnBackground} style={[s.search, text]} />
    {count > 1 && <View style={s.pagination}>
      <Pressable accessibilityRole="button" accessibilityLabel="Previous Contents spread" disabled={disabled || page === 0}
        onPress={() => onPage(page - 1)} style={[s.control, page === 0 && s.dim]}>
        <Text style={text}>Previous</Text>
      </Pressable>
      <Text accessibilityLiveRegion="polite" style={text}>{page + 1} / {count}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel="Next Contents spread" disabled={disabled || page === count - 1}
        onPress={() => onPage(page + 1)} style={[s.control, page === count - 1 && s.dim]}>
        <Text style={text}>Next</Text>
      </Pressable>
    </View>}
  </View>;
}

export function JournalContents({ items, rowsPerSheet, disabled, isSearching, onToday, onChoose }: {
  items: ContentsEntry[];
  rowsPerSheet: number;
  disabled: boolean;
  isSearching: boolean;
  onToday: () => void;
  onChoose: (item: ContentsEntry) => void;
}) {
  const sheet = (right: boolean, start: number) =>
    <View style={[s.sheet, right ? s.right : s.left]}>
      {right ? <Pressable accessibilityRole="button" disabled={disabled} onPress={onToday} style={s.heading}>
        <Text numberOfLines={1} style={s.paper}>Open today’s pages</Text>
      </Pressable>
        : <Text accessibilityRole="header" style={[s.heading, s.paper]}>Contents</Text>}
      {!right && !items.length && isSearching && <Text style={s.paper}>No matching entries</Text>}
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
  controls: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 4, paddingHorizontal: 10 },
  search: { flex: 1, minWidth: 115, paddingHorizontal: 6, minHeight: 44, borderBottomWidth: StyleSheet.hairlineWidth },
  pagination: { flexDirection: "row", alignItems: "center", gap: 4 },
  control: { minHeight: 44, justifyContent: "center", paddingHorizontal: 4 },
  dim: { opacity: 0.45 },
  handwriting: { fontFamily: "Kalam", fontSize: 13 },
  sheet: { position: "absolute", top: "13%", bottom: "14%", width: "36%", overflow: "hidden" },
  left: { left: "11%" },
  right: { right: "11%" },
  heading: { minHeight: 28, justifyContent: "center" },
  item: { minHeight: 39, justifyContent: "center" },
  paper: { fontFamily: "Kalam", color: "#3A2023", fontSize: 14 },
  title: { fontFamily: "Kalam", color: "#644A3D", fontSize: 12 },
});
