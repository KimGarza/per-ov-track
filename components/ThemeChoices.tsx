import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from './Themed';
import { fieldWebProps } from './FieldBox';
import { themeOptions, themes } from '@/constants/Theme';
import { useAppTheme } from './ThemeProvider';

/** A distinct, anchored group that stays open while themes are previewed. */
export function ThemeChoices() {
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const { name, setName, theme, themeError, styles: g } = useAppTheme();
  return <View style={g.themePopover}>
    <View accessible={false} style={[g.themePopoverPointer, { pointerEvents: "none" }]} />
    <View accessibilityRole="radiogroup" accessibilityLabel="Choose a theme" style={g.themePopoverOptions}>
      {themeOptions.map(option => {
        const selected = name === option.id;
        return <Pressable {...fieldWebProps} key={option.id} accessibilityRole="radio" accessibilityLabel={option.label}
          accessibilityState={{ checked: selected }} onHoverIn={() => setHovered(option.id)} onHoverOut={() => setHovered(null)} onFocus={() => setFocused(option.id)} onBlur={() => setFocused(null)} onPress={() => setName(option.id)}
          style={({ pressed }) => [g.themeOption, { borderRadius: theme.radius.sm, borderColor: "transparent" },
            selected && { backgroundColor: theme.colors.roseWash }, hovered === option.id && g.interactionHover,
            focused === option.id && { borderColor: theme.colors.primaryAction }, pressed && { opacity: 0.75 }]}>
          <View accessible={false} style={[g.themeSwatch, { backgroundColor: themes[option.id].colors.background, borderColor: themes[option.id].colors.primaryAction }]} />
          <Text style={[g.label, { flex: 1, flexShrink: 1, fontSize: 14 }]}>{option.label}</Text>
          <View accessible={false} style={[g.themeCheck, { borderRadius: theme.radius.sm }, selected && { backgroundColor: theme.colors.primaryAction }]}>
            {selected && <Text style={{ color: theme.colors.primaryActionText, fontSize: 13 }}>✓</Text>}
          </View>
        </Pressable>;
      })}
    </View>
    {!!themeError && <Text accessibilityRole="alert" style={g.errorText}>{themeError}</Text>}
  </View>;
}
