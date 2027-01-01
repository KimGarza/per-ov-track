import { type ComponentRef, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SymbolView } from "expo-symbols";
import { Text } from "@/components/Themed";
import { designTokens } from "@/constants/Theme";
import type { DiaryFormatting } from "@/utils/cycle";
import { OptionPopover, type AnchorRect } from "./OptionPopover";
import { useAppTheme } from "./ThemeProvider";

export const defaultDiaryStyle: DiaryFormatting = { font: "theme", ink: "text", highlight: "none" };
export const diaryInk = { text: "#3A2023", rose: "#842438", olive: "#35472B", pink: "#AB2C65", plum: "#632750", violet: "#64428A" };
export const diaryHighlight = { none: "transparent", rose: "#F6A7B3BB", sage: "#BBDA8EBB", purple: "#C8A3E9BB", blue: "#96C9F4BB" };
export function diaryFont(font: DiaryFormatting["font"]) {
  return font === "theme" ? "Kalam" : font === "system" ? designTokens.fonts.body : font;
}

const choices = {
  font: [
    { id: "theme", label: "Handwritten" },
    { id: "DancingScript", label: "Dancing Script" },
    { id: "Allura", label: "Allura cursive" },
    { id: "PatrickHand", label: "Patrick Hand" },
    { id: "CormorantGaramond", label: "Lovely serif" },
    { id: "SpaceMono", label: "Little typewriter" },
    { id: "system", label: "Simple & soft" },
  ],
  ink: [{ id: "text", label: "Classic ink" }, { id: "rose", label: "Rose ink" }, { id: "olive", label: "Olive ink" }, { id: "pink", label: "Pink ink" }, { id: "plum", label: "Plum ink" }, { id: "violet", label: "Violet ink" }],
  highlight: [{ id: "none", label: "No highlight" }, { id: "rose", label: "Blush highlight" }, { id: "sage", label: "Sage highlight" }, { id: "purple", label: "Purple highlight" }, { id: "blue", label: "Blue highlight" }],
  size: [12, 14, 15, 16, 18, 20, 24, 28].map(id => ({ id, label: String(id) })),
} as const;
const tools = [{ slot: "font", label: "Font" }, { slot: "ink", label: "Ink color" }, { slot: "highlight", label: "Highlight" }] as const;

export function JournalTools({ value, onChange, disabled, onBullets, defaultSize, compact = false }: {
  value: DiaryFormatting;
  onChange: (value: DiaryFormatting, slot: keyof DiaryFormatting) => void;
  disabled: boolean;
  onBullets: () => void;
  defaultSize: number;
  compact?: boolean;
}) {
  const { theme, styles: g } = useAppTheme();
  type MenuSlot = keyof typeof choices;
  const anchors = useRef<Partial<Record<MenuSlot, ComponentRef<typeof Pressable> | null>>>({});
  const [menu, setMenu] = useState<{ slot: MenuSlot; anchor: AnchorRect } | null>(null);
  const open = (slot: MenuSlot) => anchors.current[slot]?.measureInWindow((x, y, width, height) =>
    setMenu({ slot, anchor: { x, y, width, height } }));
  return <View style={{ flex: 1, minWidth: 0 }}>
    <View style={{ flexDirection: "row", alignItems: "center", flexWrap: compact ? "wrap" : "nowrap", paddingHorizontal: compact ? 6 : 10, paddingVertical: 2, justifyContent: "space-between", columnGap: compact ? 0 : 8, borderWidth: 1, borderRadius: 10,
      backgroundColor: theme.colors.surface, borderColor: theme.colors.border }}>
      <View style={{ flexDirection: "row", alignItems: "center", width: compact ? "100%" : undefined, flex: compact ? undefined : 1.5, justifyContent: "space-between" }}>
      {tools.map(({ slot, label }, index) => (
        <View key={slot} style={{ flex: slot === "font" ? 0.85 : 1.1, minWidth: 0, flexDirection: "row", alignItems: "center" }}>
          {index > 0 && <View style={{ width: 1, height: 18, backgroundColor: theme.colors.border }} />}
          <Pressable ref={node => { anchors.current[slot] = node; }} accessibilityRole="button" accessibilityLabel={slot === "ink" ? "Ink color" : label}
            accessibilityState={{ expanded: menu?.slot === slot, disabled }} disabled={disabled}
            onPress={() => open(slot)}
            style={{ flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: compact ? 0 : 3,
              minHeight: 44, paddingHorizontal: compact ? 1 : 3 }}>
            <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[g.label, { flexShrink: 1, fontSize: compact ? 11 : 13 }]}>{label}</Text>
            {slot === "font" ? <Text style={[g.label, { fontSize: 15, fontFamily: diaryFont(value.font) }]}>Aa</Text>
              : <View style={{
                width: slot === "ink" ? 12 : 19, height: 12, borderRadius: 6, borderWidth: 1,
                borderColor: theme.colors.border, backgroundColor: slot === "ink" ? diaryInk[value.ink] : diaryHighlight[value.highlight],
              }} />}
            <Text style={[g.label, { fontSize: 13 }]}>⌄</Text>
          </Pressable>
        </View>
      ))}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", width: compact ? "100%" : undefined, flex: compact ? undefined : 1, justifyContent: "space-between" }}>
      {(["bold", "italic", "underline"] as const).map((slot, index) => <Pressable key={slot}
        accessibilityRole="button" accessibilityLabel={slot} accessibilityState={{ selected: !!value[slot], disabled }}
        disabled={disabled} onPress={() => onChange({ ...value, [slot]: !value[slot] }, slot)}
        style={{ minHeight: 36, minWidth: 28, alignItems: "center", justifyContent: "center", backgroundColor: value[slot] ? theme.colors.roseWash : undefined }}>
        <Text style={[g.label, { fontWeight: index === 0 ? "bold" : "normal", fontStyle: index === 1 ? "italic" : "normal", textDecorationLine: index === 2 ? "underline" : "none" }]}>{["B", "I", "U"][index]}</Text>
      </Pressable>)}
      <Pressable ref={node => { anchors.current.size = node; }} accessibilityRole="button" accessibilityLabel="Font size"
        disabled={disabled} onPress={() => open("size")} style={{ minHeight: 36, minWidth: 30, alignItems: "center", justifyContent: "center" }}>
        <Text style={g.label}>{value.size ?? defaultSize}⌄</Text>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel="Toggle bullet list" disabled={disabled} onPress={onBullets}
        style={{ minHeight: 36, minWidth: 30, alignItems: "center", justifyContent: "center" }}>
        <SymbolView name={{ ios: "list.bullet", android: "format_list_bulleted", web: "format_list_bulleted" }} size={16} tintColor={theme.colors.text} />
      </Pressable>
      </View>
    </View>
    {menu && <OptionPopover anchor={menu.anchor} onClose={() => setMenu(null)}>
      <ScrollView keyboardShouldPersistTaps="handled">
        {choices[menu.slot].map(option => <Pressable key={option.id} accessibilityRole="button"
          accessibilityState={{ selected: value[menu.slot] === option.id }}
          onPress={() => {
            onChange({ ...value, [menu.slot]: option.id }, menu.slot);
            setMenu(null);
          }} style={[g.outlineButton, { borderWidth: 0, alignItems: "flex-start",
            backgroundColor: value[menu.slot] === option.id ? theme.colors.roseWash : theme.colors.surface }]}>
          <Text style={[g.label, { fontFamily: menu.slot === "font" ? diaryFont(option.id as DiaryFormatting["font"]) : theme.fonts.body }]}>
            {option.label}
          </Text>
        </Pressable>)}
      </ScrollView>
    </OptionPopover>}
  </View>;
}
