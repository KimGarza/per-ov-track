import { type ComponentRef, useEffect, useRef } from "react";
import { TextInput } from "react-native";
import type { JournalFieldProps } from "./JournalField.types";
import { useAppTheme } from "./ThemeProvider";
import { JournalLettering } from "./JournalLettering";
import { diaryFont, diaryInk } from "./JournalTools";

export const journalPlaceholderInk = "#8B6559";

export function JournalField({
  label, value, formatting, runs, editable, autoFocus, resumeEditing, multiline, maxLength, placeholder, style, onChange, onSelection,
}: JournalFieldProps) {
  const { theme } = useAppTheme();
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  useEffect(() => {
    if (!resumeEditing) return;
    const frame = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [resumeEditing]);
  return <TextInput ref={input} testID="journal-paper-input" accessibilityLabel={label}
    underlineColorAndroid="transparent" cursorColor={theme.colors.primaryAction} editable={editable} autoFocus={autoFocus} multiline={multiline}
    maxLength={maxLength} placeholder={placeholder} placeholderTextColor={journalPlaceholderInk}
    onSelectionChange={({ nativeEvent: { selection } }) => onSelection(selection.start, selection.end)}
    onChangeText={onChange} style={[style, { color: diaryInk[formatting.ink], fontFamily: diaryFont(formatting.font) }]}>
    {value ? <JournalLettering value={value} formatting={formatting} runs={runs} /> : null}
  </TextInput>;
}
