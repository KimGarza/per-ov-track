import { createElement, type ComponentRef, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { Text } from "@/components/Themed";
import { journalLimits } from "@/server/api/sync-rules.mjs";
import type { DiaryFormatting, DiaryPage } from "@/utils/cycle";
import { JournalField, journalPlaceholderInk } from "./JournalField";
import { JournalLettering } from "./JournalLettering";
import { diaryFont, diaryInk } from "./JournalTools";
import { OptionPopover, type AnchorRect } from "./OptionPopover";
import { useAppTheme } from "./ThemeProvider";

export type JournalTextField = "title" | "entry";
export type JournalSelection = { page: number; field: JournalTextField; start: number; end: number };
const placeholder = journalPlaceholderInk;

export function JournalInputStyles() {
  return Platform.OS === "web" ? createElement("style", null, `
    [data-testid="journal-paper-input"] {
      appearance: none;
      border: 0 !important;
      outline: none !important;
      box-shadow: none !important;
      background: transparent !important;
    }
    div[data-testid="journal-paper-input"]:empty::before {
      content: attr(data-placeholder);
      color: #8B6559;
      pointer-events: none;
    }
    div[data-testid="journal-paper-input"],
    textarea[data-testid="journal-paper-input"],
    [data-testid="journal-paper-scroll"] {
      scrollbar-width: thin;
      scrollbar-color: #AA625B70 transparent;
    }
  `) : null;
}

export function JournalPageEditActions({ disabled, inset, onSave, onDiscard }: {
  disabled: boolean; inset: number; onSave: () => void; onDiscard: () => void;
}) {
  const { theme } = useAppTheme();
  return <View testID="journal-page-edit-actions" style={{ flexDirection: "row", alignItems: "center",
    justifyContent: "flex-start", paddingHorizontal: inset, gap: 8 }}>
    <Pressable accessibilityRole="button" accessibilityLabel="Save journal entry" disabled={disabled}
      onPress={onSave} style={[styles.externalAction, { backgroundColor: theme.colors.primaryAction, borderColor: theme.colors.primaryAction, opacity: disabled ? 0.5 : 1 }]}>
      <Text style={{ color: theme.colors.primaryActionText, fontSize: 15, fontWeight: "600" }}>Save</Text>
    </Pressable>
    <Pressable accessibilityRole="button" accessibilityLabel="Discard journal changes" disabled={disabled}
      onPress={onDiscard} style={[styles.externalAction, { borderColor: theme.colors.border, backgroundColor: theme.colors.surface, opacity: disabled ? 0.5 : 1 }]}>
      <Text style={{ color: theme.colors.onBackground, fontSize: 15, fontWeight: "600" }}>Discard</Text>
    </Pressable>
  </View>;
}

export function JournalPage({ number, displayNumber, right, page, formatting, editing, focusField, resumeEditing, canEdit, canAttemptEdit, date, onActivate,
  onChange, onDate, onChangeDate, onSelection, onDelete, onUndoRedo, confirmation }: {
  number: number;
  displayNumber: number;
  right: boolean;
  page: DiaryPage;
  formatting: DiaryFormatting;
  editing: boolean;
  onUndoRedo: (redo: boolean) => void;
  focusField?: JournalTextField;
  resumeEditing?: { field: JournalTextField; revision: number };
  canEdit: boolean;
  canAttemptEdit: boolean;
  date: string;
  onActivate: (field: JournalTextField) => void;
  onChange: (field: JournalTextField, value: string) => void;
  onDate: () => void;
  onChangeDate: (date: "today" | "clear") => void;
  onDelete: () => void;
  confirmation?: "delete" | "discard";
  onSelection: (value: JournalSelection) => void;
}) {
  const { styles: g } = useAppTheme();
  const danger = "#842438";
  const options = useRef<ComponentRef<typeof Pressable>>(null);
  const dateButton = useRef<ComponentRef<typeof Pressable>>(null);
  const [menu, setMenu] = useState<{ type: "entry" | "date"; rect: AnchorRect }>();
  const openMenu = (type: "entry" | "date") => (type === "entry" ? options : dateButton).current?.measureInWindow(
    (x, y, width, height) => setMenu({ type, rect: { x, y, width, height } }));

  const location = right ? "Right" : "Left";
  const ink = { color: diaryInk[formatting.ink], fontFamily: diaryFont(formatting.font) };
  const selection = (field: JournalTextField, start: number, end: number) =>
    onSelection({ page: number, field, start, end });
  return <View style={[styles.page, right ? styles.right : styles.left]}>
    {!editing && <View style={styles.pageActions}>
      {canEdit && !!(page.title || page.entry) && <Pressable ref={options} accessibilityRole="button" accessibilityLabel="Entry options"
        onPress={() => openMenu("entry")} style={styles.iconButton} hitSlop={4}>
        <Text style={styles.pageAction}>⋮</Text>
      </Pressable>}
    </View>}
    {menu && <OptionPopover anchor={menu.rect} align={menu.type === "date" ? "center" : "auto"} onClose={() => setMenu(undefined)}>
      {menu.type === "entry" ? <Pressable accessibilityRole="button" style={g.outlineButton} onPress={() => { setMenu(undefined); onDelete(); }}>
        <Text style={[g.label, { color: danger }]}>Delete entry</Text>
      </Pressable> : <View style={{ gap: 5 }}>
        <Pressable accessibilityRole="button" style={[g.outlineButton, { minHeight: 38, paddingVertical: 4 }]} onPress={() => { setMenu(undefined); onChangeDate("today"); }}>
          <Text style={g.label}>Change to today</Text>
        </Pressable>
        <Pressable accessibilityRole="button" style={[g.outlineButton, { minHeight: 38, paddingVertical: 4 }]} onPress={() => { setMenu(undefined); onChangeDate("clear"); }}>
          <Text style={g.label}>Remove date</Text>
        </Pressable>
      </View>}
    </OptionPopover>}
    <View style={styles.titleRow}>
      {editing ? <JournalField autoFocus={focusField === "title"} resumeEditing={resumeEditing?.field === "title" ? resumeEditing.revision : undefined} label={location + " page title"} value={page.title} editable={canEdit && !confirmation}
        maxLength={journalLimits.titleLength} placeholder="Title (optional)" formatting={formatting} runs={page.titleFonts}
        onSelection={(start, end) => selection("title", start, end)}
        onChange={value => onChange("title", value)} onUndoRedo={onUndoRedo} style={styles.title} />
        : <Pressable style={styles.titlePreview} disabled={!canAttemptEdit} onPress={() => onActivate("title")}
          accessibilityRole="button" accessibilityLabel={`Edit ${location.toLowerCase()} page title`}>
          <Text numberOfLines={1} style={[styles.title, ink, !page.title && styles.placeholder]}>
            {page.title ? <JournalLettering value={page.title} formatting={formatting} runs={page.titleFonts} /> : "Title (optional)"}
          </Text>
        </Pressable>}
      {page.dated ? editing ? <Pressable ref={dateButton} accessibilityRole="button" accessibilityLabel="Edit journal page date"
        onPress={() => openMenu("date")} hitSlop={4}><Text numberOfLines={1} style={styles.date}>{date}</Text></Pressable>
        : <Text numberOfLines={1} style={styles.date}>{date}</Text>
        : (canEdit || canAttemptEdit) && <Pressable accessibilityRole="button" accessibilityLabel={`Add date to ${location.toLowerCase()} page`}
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
    {editing ? <JournalField autoFocus={focusField === "entry"} resumeEditing={resumeEditing?.field === "entry" ? resumeEditing.revision : undefined} label={location + " diary entry"} editable={canEdit && !confirmation} multiline value={page.entry}
      maxLength={number === 1 ? 20000 : journalLimits.pageLength} placeholder="What is on your heart today?"
      formatting={formatting} runs={page.entryFonts} onSelection={(start, end) => selection("entry", start, end)}
      onChange={value => onChange("entry", value)} onUndoRedo={onUndoRedo} style={[styles.body, styles.input]} />
      : <ScrollView testID="journal-paper-scroll" nestedScrollEnabled indicatorStyle="black"
        style={styles.body} contentContainerStyle={styles.readContent}>
        <Pressable style={styles.readContent} accessibilityRole="button"
          accessibilityLabel={`Edit ${location.toLowerCase()} diary entry`} disabled={!canAttemptEdit} onPress={() => onActivate("entry")}>
          <Text style={[styles.writing, ink, !page.entry && styles.placeholder]}>
            {page.entry ? <JournalLettering value={page.entry} formatting={formatting} runs={page.entryFonts} /> : "What is on your heart today?"}
          </Text>
        </Pressable>
      </ScrollView>}
    <Text style={styles.pageNumber}>{displayNumber}</Text>
  </View>;
}

const styles = StyleSheet.create({
  page: { position: "absolute", top: "13%", bottom: "14%", width: "36%", overflow: "hidden" },
  left: { left: "11%" },
  right: { right: "11%" },
  pageActions: { flexDirection: "row", alignItems: "center", alignSelf: "flex-end", height: 24, gap: 4, maxWidth: "100%" },
  iconButton: { width: 22, height: 24, alignItems: "center", justifyContent: "center" },
  externalAction: { minWidth: 68, minHeight: 44, paddingHorizontal: 12, borderWidth: 1, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  pageAction: { color: "#842438", fontSize: 21, textAlign: "center" },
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
  pageNumber: { alignSelf: "center", fontSize: 10, color: "#79544A" },
  placeholder: { color: placeholder },
});
