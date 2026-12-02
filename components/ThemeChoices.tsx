import { Pressable, View } from 'react-native';
import { Text } from './Themed';
import { themeOptions, themes } from '@/constants/Theme';
import { useAppTheme } from './ThemeProvider';

/** A distinct, anchored group that stays open while themes are previewed. */
export function ThemeChoices() {
  const { name, setName, theme, styles: g } = useAppTheme();
  return <View style={g.themePopover}>
    <View pointerEvents="none" accessible={false} style={g.themePopoverPointer} />
    <View accessibilityRole="radiogroup" accessibilityLabel="Choose a theme" style={g.themePopoverOptions}>
      {themeOptions.map(option => {
        const selected = name === option.id;
        return <Pressable key={option.id} accessibilityRole="radio" accessibilityLabel={option.label}
          accessibilityState={{ checked: selected }} onPress={() => setName(option.id)}
          style={({ pressed }) => [g.themeOption, selected && g.themeOptionSelected, pressed && { opacity: 0.75 }]}>
          <View accessible={false} style={[g.themeSwatch, { backgroundColor: themes[option.id].colors.background, borderColor: themes[option.id].colors.primary }]} />
          <Text style={[g.label, { flex: 1, flexShrink: 1, fontSize: 14 }]}>{option.label}</Text>
          <View accessible={false} style={[g.themeCheck, selected && { backgroundColor: theme.colors.primary }]}>
            {selected && <Text style={{ color: theme.colors.onPrimary, fontSize: 13 }}>✓</Text>}
          </View>
        </Pressable>;
      })}
    </View>
  </View>;
}
