import { Platform, Pressable, StyleSheet, View, type PressableProps, type StyleProp, type TextStyle, type ViewProps } from "react-native";
import { useAppTheme } from "./ThemeProvider";

// The marker belongs to the control itself, including controls rendered in a web portal.
export const fieldWebProps = Platform.OS === "web" ? { dataSet: { themeField: "standard" } } : {};

// Consumers own layout and typography. Only the shared field can draw its edge.
export function fieldLayout<T extends TextStyle>(style: StyleProp<T>): T | undefined {
  const flattened = StyleSheet.flatten(style);
  if (!flattened) return undefined;
  return Object.fromEntries(Object.entries(flattened).filter(([property]) =>
    !/^(border|outline|shadow|boxShadow|elevation$|filter$)/.test(property))) as T;
}

export function FieldBox({ style, ...props }: ViewProps) {
  const { styles: g } = useAppTheme();
  return <View {...props} {...fieldWebProps} style={[fieldLayout(style), g.fieldBorder]} />;
}

export function FieldButton({ style, ...props }: Omit<PressableProps, "style"> & { style?: ViewProps["style"] }) {
  const { styles: g } = useAppTheme();
  return <Pressable {...props} {...fieldWebProps} style={[fieldLayout(style), g.fieldBorder]} />;
}
