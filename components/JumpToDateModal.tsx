import { ModalCloseButton } from "./ModalCloseButton";
import { FieldButton, fieldWebProps } from "./FieldBox";
import { HistoryModal } from "./HistoryModal";
import { useState } from 'react';
import { dateKey } from "@/utils/cycle";
import { Pressable, ScrollView, Text, View } from 'react-native';
import { useAppTheme } from './ThemeProvider';

const months = Array.from({ length: 12 }, (_, index) =>
  new Date(2026, index, 1).toLocaleDateString(undefined, { month: 'long' }));
const years = Array.from({ length: 301 }, (_, index) => 2200 - index);
const optionsHeight = 224;
type DatePart = 'Month' | 'Day' | 'Year';

export function JumpToDateModal({ visible, initial, onClose, onJump, minDate }: {
  visible: boolean; initial: Date; minDate?: string; onClose: () => void; onJump: (date: Date) => void;
}) {
  const { theme, styles: g } = useAppTheme();
  const [date, setDate] = useState(initial);
  const [expanded, setExpanded] = useState<DatePart>();
  const year = date.getFullYear(), month = date.getMonth(), day = date.getDate();
  const daysIn = (y: number, m: number) => new Date(y, m + 1, 0).getDate();
  const fields = [
    { label: 'Month', value: month, values: months.map((_, index) => index).filter(index => !minDate || dateKey(new Date(year, index + 1, 0)) >= minDate), format: (v: number) => months[v] },
    { label: 'Day', value: day, values: Array.from({ length: daysIn(year, month) }, (_, i) => i + 1).filter(value => !minDate || dateKey(new Date(year, month, value)) >= minDate), format: String },
    { label: 'Year', value: year, values: years.filter(value => !minDate || value >= Number(minDate.slice(0, 4))), format: String },
  ] as const;
  const select = (part: DatePart, value: number) => {
    const y = part === 'Year' ? value : year;
    const m = part === 'Month' ? value : month;
    const next = new Date(y, m, part === 'Day' ? value : Math.min(day, daysIn(y, m)));
    if (minDate && dateKey(next) < minDate) {
      const [yr, mo, dy] = minDate.split('-').map(Number);
      setDate(new Date(yr, mo - 1, dy));
    } else setDate(next);
    setExpanded(undefined);
  };
  const active = fields.find(field => field.label === expanded);
  return <HistoryModal visible={visible} historyDepth={expanded ? 2 : 1} transparent animationType="fade" onRequestClose={() => { if (expanded) setExpanded(undefined); else onClose(); }}>
    <View style={{ flex: 1, justifyContent: 'center', padding: theme.spacing.md, backgroundColor: theme.colors.overlay }}>
      <View style={[g.card, { gap: theme.spacing.md, maxWidth: 520, width: '100%', alignSelf: 'center' }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
          <Text accessibilityRole="header" style={g.heading}>Jump to date</Text>
          <ModalCloseButton label="Close jump to date" onPress={onClose} />
        </View>
        <View style={{ flexDirection: 'row', gap: theme.spacing.xs }}>
          {fields.map(field => <View key={field.label} style={{ flex: field.label === 'Month' ? 2 : 1, gap: theme.spacing.xs }}>
            <Text style={g.label}>{field.label}</Text>
            <FieldButton accessibilityRole="button" accessibilityLabel={field.label + ', ' + field.format(field.value)} accessibilityState={{ expanded: field.label === expanded }}
              onPress={() => setExpanded(expanded === field.label ? undefined : field.label)}
              style={{ width: '100%', minWidth: 0, minHeight: theme.layout.touchTarget, backgroundColor: theme.colors.surface,
                flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: theme.spacing.sm, paddingVertical: theme.spacing.md }}>
              <Text numberOfLines={1} adjustsFontSizeToFit style={[g.label, { flexShrink: 1 }]}>{field.format(field.value)}</Text>
              <Text style={g.label}>⌄</Text>
            </FieldButton>
          </View>)}
        </View>
        {active && <ScrollView key={active.label} style={{ maxHeight: optionsHeight }} contentOffset={{ x: 0, y: Math.max(0, active.values.indexOf(active.value) - 2) * 44 }}>
          {active.values.map(value => <Pressable {...fieldWebProps} key={value} accessibilityRole="button" accessibilityState={{ selected: value === active.value }} onPress={() => select(active.label, value)}
            style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: theme.spacing.sm }}>
            <Text style={g.label}>{active.format(value)}{value === active.value ? " ✓" : ""}</Text>
          </Pressable>)}
        </ScrollView>}
        <Pressable accessibilityRole="button" onPress={() => { onJump(date); onClose(); }} style={g.button}><Text style={g.buttonText}>Jump to date</Text></Pressable>
      </View>
    </View>
  </HistoryModal>;
}
