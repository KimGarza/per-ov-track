import { DatePickerField } from "./DatePickerDialog";
import { Pressable } from "react-native";
import { SymbolView } from "expo-symbols";
import { Text } from "./Themed";
import { ActionButton } from "./ActionButton";
import type { Theme, createGlobalStyles } from "@/constants/Theme";

export function pregnancyEditorControls(theme: Theme, g: ReturnType<typeof createGlobalStyles>, busy: boolean) {
  const insetDivider = { borderTopWidth: 1, borderColor: theme.colors.border, opacity: 0.55, marginHorizontal: 8 };
  const option = (label: string, selected: boolean, onPress: () => void, disabled = false) =>
    <Pressable key={label} accessibilityRole="button" accessibilityState={{ selected, disabled: busy || disabled }}
      disabled={busy || disabled} onPress={onPress} style={[{ paddingHorizontal: 8, paddingVertical: 12 },
        selected && { borderBottomWidth: 2, borderBottomColor: theme.colors.rose }]}>
      <Text style={[g.body, { color: selected ? theme.colors.rose : theme.colors.text }]}>{label}{selected ? " ✓" : ""}</Text>
    </Pressable>;
  const choiceButton = (label: string, selected: boolean, onPress: () => void) =>
    <ActionButton key={label} selected={selected} disabled={busy}
      style={selected ? { backgroundColor: theme.colors.roseWash, borderColor: theme.colors.primaryAction, borderWidth: 2 } : undefined}
      onPress={onPress}>{label}{selected ? " ✓" : ""}</ActionButton>;
  const trash = (label: string, onPress: () => void, disabled = false) =>
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy || disabled} onPress={onPress}
      style={{ width: 44, height: 44, justifyContent: "center", alignItems: "center", opacity: disabled ? 0.5 : 1 }}>
      <SymbolView name={{ ios: "trash", android: "delete_outline", web: "delete_outline" }} size={20} tintColor={theme.colors.text} />
    </Pressable>;
  const pencil = (label: string, onPress: () => void) =>
    <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={busy} onPress={onPress}
      style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}>
      <SymbolView name={{ ios: "pencil", android: "edit", web: "edit" }} size={21} tintColor={theme.colors.text} />
    </Pressable>;
  return { insetDivider, option, choiceButton, trash, pencil };
}

export function pregnancyDateInput(day: string, today: string, busy: boolean) {
  return function renderPregnancyDate(label: string, value: string, setter: (v: string) => void, options: {
    optional?: boolean; minDate?: string; maxDate?: string; future?: boolean; hideLabel?: boolean;
  } = {}) {
    return <DatePickerField label={label} value={value} initialDate={day > today ? today : day} disabled={busy}
    minDate={options.minDate} maxDate={options.maxDate ?? (options.future ? undefined : today)} optional={options.optional} hideLabel={options.hideLabel}
      onChange={date => setter(date ?? "")} />;
  };
}
