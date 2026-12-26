import { useOverlayHistory } from "@/hooks/useOverlayHistory";
import { useState, type ReactNode } from 'react';
import { Pressable, ScrollView, View, type TextStyle } from 'react-native';
import { Text } from './Themed';
import { FieldBox, fieldWebProps } from './FieldBox';
import { useAppTheme } from './ThemeProvider';
export function Dropdown<T extends string>({ label, value, options, onChange, disabled = false, compact = false, renderTrigger, optionTextStyle }: {
  label: string; value: T; options: readonly { value: T; label: string; disabled?: boolean }[]; onChange: (value: T) => void; disabled?: boolean; compact?: boolean; renderTrigger?: (expanded: boolean) => ReactNode; optionTextStyle?: TextStyle;
}) {
  const { theme, styles: g } = useAppTheme();
  const [open, setOpen] = useState(false);
  useOverlayHistory(open && !disabled ? 1 : 0, () => setOpen(false), true);
  const Container = renderTrigger ? View : FieldBox;
  return <Container style={renderTrigger ? undefined : g.dropdown}>
    <Pressable {...fieldWebProps} accessibilityRole="combobox" accessibilityLabel={label} accessibilityValue={{ text: options.find(option => option.value === value)?.label ?? '' }} accessibilityState={{ expanded: open && !disabled, disabled }} disabled={disabled} onPress={() => setOpen(previous => !previous)} style={[renderTrigger ? { minHeight: 38, justifyContent: "center" } : g.dropdownTrigger, compact && { minHeight: theme.layout.touchTarget, paddingVertical: theme.spacing.sm }]}>
      {renderTrigger ? renderTrigger(open && !disabled) : <>
        <Text style={[g.body, { flex: 1 }]}>{options.find(option => option.value === value)?.label}</Text><Text style={g.body}>{open ? '▴' : '▾'}</Text>
      </>}
    </Pressable>
    {open && !disabled && <ScrollView nestedScrollEnabled style={[{ maxHeight: 250 }, renderTrigger && { backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: theme.colors.border, borderRadius: theme.radius.sm }]} keyboardShouldPersistTaps="handled">{options.map(option => <Pressable {...fieldWebProps} key={option.value} accessibilityRole="button" accessibilityState={{ selected: value === option.value, disabled: option.disabled }} disabled={option.disabled} onPress={() => { onChange(option.value); setOpen(false); }} style={[g.dropdownOption, option.disabled && g.disabled]}><Text style={[g.body, optionTextStyle]}>{option.label}{value === option.value ? " ✓" : ""}</Text></Pressable>)}</ScrollView>}
  </Container>;
}
