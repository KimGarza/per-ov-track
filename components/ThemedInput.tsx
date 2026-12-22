import { useState, type ReactNode } from "react";
import { Image, StyleSheet, Text, TextInput, View, type ImageSourcePropType, type TextInputProps, type StyleProp, type ViewStyle } from "react-native";
import { useAppTheme } from "./ThemeProvider";

type Props = TextInputProps & {
  accessory?: ReactNode;
  leading?: ReactNode;
  frameStyle?: StyleProp<ViewStyle>;
  texture?: ImageSourcePropType;
  error?: boolean;
  maskWithAsterisks?: boolean;
  maskHeight?: number;
  maskFontSize?: number;
};

// All bordered text fields use one theme border. The optional frame owns it
// when an accessory or background is present; the native input never adds one.
export function ThemedInput({ style, onFocus, onBlur, accessory, leading, frameStyle, texture, error, maskWithAsterisks, maskHeight = 44, maskFontSize = 15, ...props }: Props) {
  const { theme, styles: g } = useAppTheme();
  const [focused, setFocused] = useState(false);
  const border = [focused && g.fieldFocused, error && g.fieldError];
  const focus = (event: Parameters<NonNullable<TextInputProps["onFocus"]>>[0]) => {
    setFocused(true); onFocus?.(event);
  };
  const blur = (event: Parameters<NonNullable<TextInputProps["onBlur"]>>[0]) => {
    setFocused(false); onBlur?.(event);
  };
  const masked = !!(maskWithAsterisks && props.secureTextEntry && props.value);
  const framed = !!(accessory || leading || frameStyle || texture);
  const input = <TextInput {...props} onFocus={focus} onBlur={blur} underlineColorAndroid="transparent" cursorColor={maskWithAsterisks ? "#4C3329" : props.cursorColor}
    placeholderTextColor={props.placeholderTextColor ?? theme.colors.placeholder}
    style={framed
      ? [g.fieldInput, style, { borderWidth: 0, backgroundColor: "transparent", outlineWidth: 0, boxShadow: "none" }, maskWithAsterisks && { flex: undefined, width: "100%", minHeight: maskHeight }, masked && { color: "transparent" }]
      : [g.input, style, { borderWidth: 1, borderRadius: theme.radius.sm, borderColor: theme.colors.border, outlineWidth: 0, boxShadow: "none" }, ...border]} />;
  return framed ? <View style={[g.fieldFrame, frameStyle, { borderWidth: 1, borderRadius: theme.radius.sm, borderColor: theme.colors.border, overflow: "hidden" }, ...border]}>
    {texture && <Image source={texture} resizeMode="cover" accessible={false} style={[StyleSheet.absoluteFill, { width: "100%", height: "100%", opacity: 0.48 }]} />}
    {leading}
    {maskWithAsterisks ? <View style={{ flex: 1, minWidth: 0, minHeight: maskHeight, justifyContent: "center" }}>
      {masked && <View pointerEvents="none" accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[StyleSheet.absoluteFill, { justifyContent: "center", paddingHorizontal: 7, overflow: "hidden" }]}>
        <Text numberOfLines={1} ellipsizeMode="head" style={{ color: "#4C3329", fontSize: maskFontSize, fontFamily: theme.fonts.body }}>
          {"*".repeat(Array.from(props.value ?? "").length)}
        </Text>
      </View>}
      {input}
    </View> : input}
    {accessory}
  </View> : input;
}
