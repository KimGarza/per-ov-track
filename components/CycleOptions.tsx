import { Pressable, View } from 'react-native';
import { Text } from '@/components/Themed';
import { DropMarker } from './CycleMarkers';
import { useAppTheme } from './ThemeProvider';
import type { CervicalMucus, CycleKind, PeriodFlow } from '@/utils/cycle';

const flowShades = { spotting: 0.3, light: 0.5, normal: 0.75, heavy: 1 };
const mucusOptions = [
  { value: 'dry', label: 'Dry' },
  { value: 'sticky', label: 'Sticky' },
  { value: 'creamy', label: 'Creamy' },
  { value: 'watery', label: 'Watery' },
  { value: 'stretchy', label: 'Stretchy · egg-white' },
] as const;

export function CycleOptions({ kind, flow = 'normal', mucus, onFlow, onMucus, disabled = false }: {
  kind: CycleKind;
  flow?: PeriodFlow;
  mucus?: CervicalMucus;
  onFlow: (value: PeriodFlow) => void;
  onMucus: (value: CervicalMucus | undefined) => void;
  disabled?: boolean;
}) {
  const { theme, styles: g } = useAppTheme();
  return (
    <View style={g.formSection}>
      <Text style={g.label}>{kind === 'menstrual' ? 'Period flow' : 'Cervical mucus'}</Text>
      {kind === 'menstrual' ? (
        <View style={g.row}>
          {(Object.keys(flowShades) as PeriodFlow[]).map((value) => {
            const selected = flow === value;
            return (
              <Pressable
                key={value}
                accessibilityRole="button"
                accessibilityLabel={`${value} flow`}
                accessibilityState={{ selected }}
                aria-pressed={selected}
                disabled={disabled}
                onPress={() => onFlow(value)}
                style={[g.borderlessChoice, { flex: 1, paddingVertical: theme.spacing.xs }]}
              >
                <View style={[g.iconHighlight, selected && [g.filledSelection, { borderRadius: theme.radius.sm }]]}>
                  <View style={{ opacity: flowShades[value] }}>
                    <DropMarker color={theme.colors.checkInBleedingAccent} size={26} />
                  </View>
                </View>
                <Text style={[g.tagText, { textTransform: 'capitalize' }]}>{value}</Text>
              </Pressable>
            );
          })}
        </View>
      ) : (
        <>
          <View style={g.tagRow}>
            {mucusOptions.map(({ value, label }) => {
              const selected = mucus === value;
              return (
                <Pressable
                  key={value}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  aria-pressed={selected}
                  disabled={disabled}
                  onPress={() => onMucus(selected ? undefined : value)}
                  style={g.borderlessChoice}
                >
                  <View style={[g.choiceHighlight, selected && [g.filledSelection, { borderRadius: theme.radius.sm }]]}>
                    <Text style={g.tagText}>{selected ? '✓  ' : ''}{label}</Text>
                  </View>
                </Pressable>
              );
            })}
          </View>
          <Text style={[g.caption, { fontStyle: "italic" }]}>Log what you notice. This does not confirm ovulation.</Text>
        </>
      )}
    </View>
  );
}
