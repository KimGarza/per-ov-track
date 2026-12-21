import { type ComponentRef, useRef, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { Text } from "@/components/Themed";
import { designTokens } from "@/constants/Theme";
import type { DiaryFormatting } from "@/utils/cycle";
import { OptionPopover, type AnchorRect } from "./OptionPopover";
import { useAppTheme } from "./ThemeProvider";

export const defaultDiaryStyle: DiaryFormatting = { font: "theme", ink: "text", highlight: "none" };
export const diaryInk = { text: "#3A2023", rose: "#842438", olive: "#35472B", pink: "#AB2C65", plum: "#632750", violet: "#64428A" };
export const diaryHighlight = { none: "transparent", rose: "#FFE2E266", sage: "#DCE9CA88" };
export function diaryFont(font: DiaryFormatting["font"]) {
  return font === "theme" ? "Kalam" : font === "system" ? designTokens.fonts.body : font;
}

const choices = {
  font: [
    { id: "theme", label: "Handwritten" },
    { id: "DancingScript", label: "Cursive" },
    { id: "CormorantGaramond", label: "Lovely serif" },
    { id: "SpaceMono", label: "Little typewriter" },
    { id: "system", label: "Simple & soft" },
  ],
  ink: [{ id: "text", label: "Classic ink" }, { id: "rose", label: "Rose ink" }, { id: "olive", label: "Olive ink" }, { id: "pink", label: "Pink ink" }, { id: "plum", label: "Plum ink" }, { id: "violet", label: "Violet ink" }],
  highlight: [{ id: "none", label: "No highlight" }, { id: "rose", label: "Blush highlight" }, { id: "sage", label: "Sage highlight" }],
} as const;
const tools = [{ slot: "font", label: "Font" }, { slot: "ink", label: "Ink color" }, { slot: "highlight", label: "Highlight" }] as const;

export function JournalTools({ value, onChange, disabled, compact = false }: {
  value: DiaryFormatting;
  onChange: (value: DiaryFormatting, slot: keyof DiaryFormatting) => void;
  disabled: boolean;
  compact?: boolean;
}) {
  const { theme, styles: g } = useAppTheme();
  const anchors = useRef<Partial<Record<keyof DiaryFormatting, ComponentRef<typeof Pressable> | null>>>({});
  const [menu, setMenu] = useState<{ slot: keyof DiaryFormatting; anchor: AnchorRect } | null>(null);
  return <View style={{ flexShrink: 1, minWidth: 0 }}>
    <View style={{ flexDirection: "row", alignItems: "center", borderWidth: 1, borderRadius: 10,
      backgroundColor: theme.colors.surface, borderColor: theme.colors.border }}>
      {tools.map(({ slot, label }, index) => (
        <View key={slot} style={{ flexDirection: "row", alignItems: "center" }}>
          {index > 0 && <View style={{ width: 1, height: 18, backgroundColor: theme.colors.border }} />}
          <Pressable ref={node => { anchors.current[slot] = node; }} accessibilityRole="button" accessibilityLabel={slot === "ink" ? "Ink color" : label}
            accessibilityState={{ expanded: menu?.slot === slot, disabled }} disabled={disabled}
            onPress={() => {
              anchors.current[slot]?.measureInWindow((x, y, width, height) => setMenu({ slot, anchor: { x, y, width, height } }));
            }}
            style={{ flexDirection: "row", alignItems: "center", gap: compact ? 1 : 4,
              minHeight: 44, paddingHorizontal: compact ? 3 : 6 }}>
            <Text style={[g.label, { fontSize: 13 }]}>{label}</Text>
            {slot === "font" ? <Text style={{ color: theme.colors.text, fontSize: 14, fontFamily: diaryFont(value.font) }}>Aa</Text>
              : <View style={{
                width: slot === "ink" ? 12 : 19, height: 12, borderRadius: 6, borderWidth: 1,
                borderColor: theme.colors.border, backgroundColor: slot === "ink" ? diaryInk[value.ink] : diaryHighlight[value.highlight],
              }} />}
            <Text style={[g.label, { fontSize: 13 }]}>⌄</Text>
          </Pressable>
        </View>
      ))}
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
