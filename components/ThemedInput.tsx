import { useState, type ReactNode } from "react";
import { Image, Platform, StyleSheet, Text, TextInput, View, type ImageSourcePropType, type TextInputProps, type StyleProp, type TextStyle, type ViewStyle } from "react-native";
import { fieldLayout, fieldWebProps } from "./FieldBox";
import { useAppTheme } from "./ThemeProvider";

type Props = TextInputProps & {
  accessory?: ReactNode;
  leading?: ReactNode;
  frameStyle?: StyleProp<ViewStyle>;
  framed?: boolean;
  texture?: ImageSourcePropType;
  error?: boolean;
  journal?: boolean;
  maskWithAsterisks?: boolean;
  maskHeight?: number;
  maskFontSize?: number;
};

// The outer frame owns the border when there is an accessory or texture.
// Standard fields keep that same border while focused. The journal retains its own treatment.
export function ThemedInput({ style, onFocus, onBlur, accessory, leading, frameStyle, framed: hasFrame, texture, error, journal = false, maskWithAsterisks, maskHeight = 44, maskFontSize = 15, ...props }: Props) {
  const { name, theme, styles: g } = useAppTheme();
  const [focused, setFocused] = useState(false);
  const journalFocus = journal && focused && g.fieldFocused;
  const errorStyle = journal && error && g.fieldError;
  const webAttributes = journal ? {} : fieldWebProps;
  const cursorColor = journal ? props.cursorColor : name === "sanctuary" ? theme.colors.rose : theme.colors.primaryAction;
  const caretStyle: (TextStyle & { caretColor?: typeof cursorColor }) | undefined = Platform.OS === "web" && !journal ? { caretColor: cursorColor } : undefined;
  const inputStyle = journal ? style : [fieldLayout(style), caretStyle];
  const journalOutline = journal && { outlineWidth: 0, boxShadow: "none" };
  const outerStyle = journal ? frameStyle : fieldLayout(frameStyle);
  const focus = (event: Parameters<NonNullable<TextInputProps["onFocus"]>>[0]) => {
    if (journal) setFocused(true);
    onFocus?.(event);
  };
  const blur = (event: Parameters<NonNullable<TextInputProps["onBlur"]>>[0]) => {
    if (journal) setFocused(false);
    onBlur?.(event);
  };
  const masked = !!(maskWithAsterisks && props.secureTextEntry && props.value && !focused);
  const framed = !!(hasFrame || accessory || leading || frameStyle || texture);
  const input = <TextInput {...props} {...webAttributes} onFocus={focus} onBlur={blur} underlineColorAndroid="transparent" cursorColor={cursorColor}
    aria-invalid={!journal && error ? true : undefined}
    placeholderTextColor={props.placeholderTextColor ?? theme.colors.placeholder}
    style={framed
      ? [g.fieldInput, inputStyle, { borderWidth: 0, backgroundColor: "transparent" }, journalOutline, maskWithAsterisks && { flex: undefined, width: "100%", minHeight: maskHeight }, masked && { color: "transparent" }]
      : [g.input, inputStyle, g.fieldBorder, journalOutline, journalFocus, errorStyle]} />;
  return framed ? <View {...webAttributes} style={[g.fieldFrame, outerStyle, g.fieldBorder, { overflow: "hidden" }, journalFocus, errorStyle]}>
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
