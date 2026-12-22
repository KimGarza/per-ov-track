import { useState } from "react";
import { View } from "react-native";
import { addDays, type DateRange } from "@/utils/cycle";
import { DatePickerField } from "./DatePickerDialog";
import { FieldButton } from "./FieldBox";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { useToday } from "./useToday";

const modes = [
  { id: "range", label: "Date range" },
  { id: "from", label: "Date → today" },
  { id: "before", label: "Through a date" },
  { id: "months", label: "Months" },
] as const;

export function DateSelection({ value, onChange, single = false, earliest, latest }: {
  value: DateRange; onChange: (value: DateRange) => void; single?: boolean; earliest?: string; latest?: string;
}) {
  const { styles: g } = useAppTheme();
  const today = useToday();
  const [mode, setMode] = useState<(typeof modes)[number]["id"]>("range");
  const upper = latest && latest < today ? latest : today;

  if (single) return <DatePickerField label={value.start ? "Change start date" : "Choose start date"}
    value={value.start} maxDate={upper} initialDate={upper} hideLabel
    onChange={day => onChange({ start: day, end: day })} />;

  const monthOnly = mode === "months";
  const monthEnd = (day: string) => {
    const [year, month] = day.split("-").map(Number);
    const next = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
    const end = addDays(next, -1);
    return end > upper ? upper : end;
  };
  return <View style={g.formSection}>
    <View style={g.tagRow}>{modes.map(option => <FieldButton key={option.id} accessibilityRole="button"
      accessibilityState={{ selected: mode === option.id }} onPress={() => { setMode(option.id); onChange({ start: null, end: null }); }}
      style={g.fieldOption}><Text style={g.tagText}>{option.label}{mode === option.id ? " ✓" : ""}</Text></FieldButton>)}</View>
    <DatePickerField label={mode === "before" ? "Last date" : monthOnly ? "First month" : "Start date"}
      monthOnly={monthOnly} maxDate={upper} value={mode === "before" ? value.end : value.start} onChange={day => {
        if (!day) return;
        if (mode === "before") onChange({ start: earliest && earliest <= day ? earliest : day, end: day });
        else if (mode === "from") onChange({ start: day, end: today });
        else onChange({ start: day, end: value.end && value.end >= day ? value.end : null });
      }} />
    {(mode === "range" || monthOnly) && <DatePickerField label={monthOnly ? "Last month" : "End date"}
      value={value.end} initialDate={value.start ?? upper} minDate={value.start ?? undefined} maxDate={upper}
      monthOnly={monthOnly} disabled={!value.start}
      onChange={day => onChange({ start: value.start, end: monthOnly && day ? monthEnd(day) : day })} />}
  </View>;
}
