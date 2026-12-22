import { Pressable, Text } from "react-native";
import { useAppTheme } from "./ThemeProvider";

export function ModalCloseButton({ label, onPress, disabled }: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  const { theme } = useAppTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled}
    onPress={onPress} hitSlop={4}
    style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
    <Text style={{ color: theme.colors.text, fontSize: 26 }}>×</Text>
  </Pressable>;
}
