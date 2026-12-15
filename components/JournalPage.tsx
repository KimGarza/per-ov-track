import { createElement, Fragment } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text as NativeText, TextInput, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { Text } from "@/components/Themed";
import { journalLimits } from "@/server/api/sync-rules.mjs";
import type { DiaryFontRun, DiaryFormatting, DiaryPage } from "@/utils/cycle";
import { diaryFont, diaryHighlight, diaryInk } from "./JournalTools";

export type JournalTextField = "title" | "entry";
export type JournalSelection = { page: number; field: JournalTextField; start: number; end: number };
const placeholder = "#8B6559";

export function JournalInputStyles() {
  return Platform.OS === "web" ? createElement("style", null, `
    [data-testid="journal-paper-input"] {
      appearance: none;
      border: 0 !important;
      outline: none !important;
      box-shadow: none !important;
      background: transparent !important;
    }
    textarea[data-testid="journal-paper-input"],
    [data-testid="journal-paper-scroll"] {
      scrollbar-width: thin;
      scrollbar-color: #AA625B70 transparent;
    }
  `) : null;
}

function Lettering({ value, runs }: { value: string; runs?: DiaryFontRun[] }) {
  let position = 0;
  return <>{runs?.map(run => {
    const gap = value.slice(position, run.start);
    position = run.end;
    return <Fragment key={run.start}>{gap}<NativeText style={{ fontFamily: diaryFont(run.font) }}>
      {value.slice(run.start, run.end)}
    </NativeText></Fragment>;
  })}{value.slice(position)}</>;
}

export function JournalPage({ number, right, page, formatting, editing, canEdit, date, onActivate,
  onChange, onDate, onSelection }: {
  number: number;
  right: boolean;
  page: DiaryPage;
  formatting: DiaryFormatting;
  editing: boolean;
  canEdit: boolean;
  date: string;
  onActivate: () => void;
  onChange: (field: JournalTextField, value: string) => void;
  onDate: () => void;
  onSelection: (value: JournalSelection) => void;
}) {
  const location = right ? "Right" : "Left";
  const ink = { color: diaryInk[formatting.ink], fontFamily: diaryFont(formatting.font) };
  const selection = (field: JournalTextField, start: number, end: number) =>
    onSelection({ page: number, field, start, end });
  return <View style={[styles.page, right ? styles.right : styles.left, { backgroundColor: diaryHighlight[formatting.highlight] }]}>
    <View style={styles.titleRow}>
      {editing ? <TextInput testID="journal-paper-input" accessibilityLabel={location + " page title"}
        underlineColorAndroid="transparent" value={page.title} editable={canEdit}
        maxLength={journalLimits.titleLength} placeholder="Title (optional)" placeholderTextColor={placeholder}
        onFocus={() => selection("title", 0, 0)}
        onSelectionChange={({ nativeEvent: { selection: range } }) => selection("title", range.start, range.end)}
        onChangeText={value => onChange("title", value)} style={[styles.title, ink]} />
        : <Pressable style={styles.titlePreview} disabled={!canEdit} onPress={onActivate}
          accessibilityRole="button" accessibilityLabel={`Edit ${location.toLowerCase()} page title`}>
          <Text numberOfLines={1} style={[styles.title, ink, !page.title && styles.placeholder]}>
            <Lettering value={page.title || "Title (optional)"} runs={page.titleFonts} />
          </Text>
        </Pressable>}
      {page.dated ? <Text numberOfLines={1} style={styles.date}>{date}</Text>
        : canEdit && <Pressable accessibilityRole="button" accessibilityLabel={`Add date to ${location.toLowerCase()} page`}
          onPress={onDate} style={styles.dateButton} hitSlop={4}>
          <Text style={styles.date}>Add date</Text>
        </Pressable>}
    </View>
    <View style={[styles.titleLine, { pointerEvents: "none" }]}>
      <Svg width="100%" height={5} viewBox="0 0 120 5" preserveAspectRatio="none">
        <Path d={right ? "M0 1 C9 1 15 4 34 4 H120" : "M0 4 H86 C105 4 111 1 120 1"}
          stroke={placeholder} strokeWidth={0.6} fill="none" />
      </Svg>
    </View>
    {editing ? <TextInput testID="journal-paper-input" accessibilityLabel={location + " diary entry"}
      underlineColorAndroid="transparent" editable={canEdit} multiline value={page.entry}
      maxLength={number === 1 ? 20000 : journalLimits.pageLength} placeholder="What is on your heart today?"
      placeholderTextColor={placeholder} onFocus={() => selection("entry", 0, 0)}
      onSelectionChange={({ nativeEvent: { selection: range } }) => selection("entry", range.start, range.end)}
      onChangeText={value => onChange("entry", value)} style={[styles.body, styles.input, ink]} />
      : <ScrollView testID="journal-paper-scroll" nestedScrollEnabled indicatorStyle="black"
        style={styles.body} contentContainerStyle={styles.readContent}>
        <Pressable style={styles.readContent} accessibilityRole="button"
          accessibilityLabel={`Edit ${location.toLowerCase()} diary entry`} disabled={!canEdit} onPress={onActivate}>
          <Text style={[styles.writing, ink, !page.entry && styles.placeholder]}>
            <Lettering value={page.entry || "What is on your heart today?"} runs={page.entryFonts} />
          </Text>
        </Pressable>
      </ScrollView>}
  </View>;
}

const styles = StyleSheet.create({
  page: { position: "absolute", top: "13%", bottom: "14%", width: "36%", overflow: "hidden" },
  left: { left: "11%" },
  right: { right: "11%" },
  titleRow: { flexDirection: "row", alignItems: "center", minHeight: 26, gap: 3 },
  titlePreview: { flex: 1, minWidth: 0 },
  title: { flex: 1, minWidth: 0, height: 23, padding: 0, fontSize: 15, borderWidth: 0 },
  titleLine: { height: 5, marginTop: -1 },
  dateButton: { flexShrink: 0, borderRadius: 12, paddingHorizontal: 5, paddingVertical: 3, backgroundColor: "#AD625B22" },
  date: { color: "#79544A", fontFamily: "Kalam", fontSize: 11, flexShrink: 0 },
  body: { flex: 1, minHeight: 0, paddingVertical: 3 },
  input: { borderWidth: 0, paddingHorizontal: 0, textAlignVertical: "top", fontSize: 16 },
  readContent: { flexGrow: 1 },
  writing: { fontSize: 16 },
  placeholder: { color: placeholder },
});
