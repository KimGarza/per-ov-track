import { Pressable, View } from "react-native";
import Svg, { Path } from "react-native-svg";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { bookRatio } from "./JournalSpread";

export function journalPaperWidth(width: number, height: number) {
  return width ? Math.min(Math.max(1, width - (width >= 600 ? 24 : 4)), Math.max(650, (height - 95) * bookRatio), 1240) : 1240;
}

// A compact viewport pans across one page; a landscape or wide tablet
// shows the complete spread while preserving its aspect ratio.
export const journalIsCompact = (width: number) => width > 0 && width < 600;
export const journalTopGap = (height: number) => Math.max(18, Math.min(29, height * 0.035));

export function JournalHeader({ width, inset, onClose, busy }: { width: number; inset: number; onClose: () => void; busy?: boolean }) {
  const { styles: g, theme } = useAppTheme();
  return <View style={{ width: "100%", maxWidth: width, alignSelf: "center", flexDirection: "row", alignItems: "center", paddingRight: 7, paddingTop: 5, paddingLeft: inset }}>
    <View style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 8 }}>
      <Text accessibilityRole="header" style={[g.heading, { flexShrink: 1, color: theme.colors.onBackground }]}>My Little Journal</Text>
      <Svg width={22} height={22} viewBox="0 0 24 24" aria-hidden>
        <Path fill={theme.colors.onBackground} fillRule="evenodd" d="M17 2l5 5-3 3-3 9-13 3 3-13 8-4 3-3ZM5 19l7-7a2 2 0 1 0-1-1l-7 7-.5 2 1.5-1Z" />
      </Svg>
    </View>
    <Pressable accessibilityRole="button" accessibilityLabel="Close journal" disabled={busy} onPress={onClose} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
      <Text style={{ color: theme.colors.onBackground, fontSize: 28 }}>×</Text>
    </Pressable>
  </View>;
}
