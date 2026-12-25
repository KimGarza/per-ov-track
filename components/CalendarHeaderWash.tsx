import { Platform, StyleSheet, View } from "react-native";
import { useAppTheme } from "./ThemeProvider";

export function CalendarHeaderWash() {
  const { name, theme } = useAppTheme();
  if (name !== "grace") return null;
  const gradient = `linear-gradient(180deg, ${theme.colors.surface}96, ${theme.colors.surface}00)`;
  const fill = Platform.OS === "web" ? { backgroundImage: gradient } : { experimental_backgroundImage: gradient };
  return <View accessible={false} pointerEvents="none"
    style={[StyleSheet.absoluteFill, { bottom: -6, borderRadius: theme.radius.sm }, fill]} />;
}
