import { useState, type ReactNode } from 'react';
import { Platform, Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useAppTheme } from './ThemeProvider';

type Variant = 'primary' | 'outline' | 'quiet' | 'danger';
function mixHex(start: string, end: string, fraction: number) {
  const parse = (value: string) => value.replace('#', '').match(/.{2}/g)?.map(v => parseInt(v, 16));
  const a = parse(start), b = parse(end);
  if (!a || !b || a.length !== 3 || b.length !== 3) return start;
  return '#' + a.map((value, i) => Math.round(value + (b[i] - value) * fraction).toString(16).padStart(2, '0')).join('');
}
export function ActionButton({ children, onPress, disabled, variant = 'outline', style, leading, trailing, selected }: {
  children: ReactNode; onPress: () => void; disabled?: boolean; variant?: Variant; style?: StyleProp<ViewStyle>; leading?: ReactNode; trailing?: ReactNode; selected?: boolean;
}) {
  const { theme, styles: g } = useAppTheme();
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const c = theme.colors;
  const danger = variant === 'danger';
  const gradient = variant === 'primary' || danger;
  const from = danger ? c.danger : c.primaryAction;
  const to = danger ? c.dangerEnd : c.primaryActionGradientEnd;
  return <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} accessibilityState={{ disabled: !!disabled, selected }} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)} style={({ pressed }) => [{
    alignSelf: 'flex-start', minHeight: theme.layout.touchTarget, minWidth: 110, paddingHorizontal: 18, paddingVertical: 11,
    borderRadius: theme.radius.sm, alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    borderWidth: variant === 'quiet' ? 0 : 1, borderColor: danger ? c.danger : c.border,
    backgroundColor: variant === 'quiet' ? 'transparent' : (hovered || focused) && !disabled ? c.roseWash : c.surface, opacity: disabled ? theme.opacity.disabled : pressed ? 0.8 : 1,
  }, style, (hovered || focused) && !disabled && g.buttonInteraction, Platform.OS === "web" && { outlineWidth: 0 }]}>
    {gradient && <View style={{ pointerEvents: "none", position: 'absolute', inset: 0, flexDirection: 'row' }}>
      {Array.from({ length: 32 }, (_, i) => <View key={i} style={{ flex: 1, backgroundColor: mixHex(from, to, i / 31) }} />)}
    </View>}
    {leading || trailing ? <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
      {leading}<Text style={{ color: danger ? c.onDanger : gradient ? c.primaryActionText : c.text, fontSize: 14, fontWeight: '600' }}>{children}</Text>{trailing}
    </View> : <Text style={{ color: danger ? c.onDanger : gradient ? c.primaryActionText : c.text, fontSize: 14, fontWeight: '600' }}>{children}</Text>}
  </Pressable>;
}
