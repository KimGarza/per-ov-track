import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Text } from './Themed';
import { themeOptions, themes } from '@/constants/Theme';
import { useAppTheme } from './ThemeProvider';

/** A distinct, anchored group that stays open while themes are previewed. */
export function ThemeChoices() {
  const [hovered, setHovered] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const { name, setName, theme, themeError, styles: g } = useAppTheme();
  return <View style={g.themePopover}>
    <View pointerEvents="none" accessible={false} style={g.themePopoverPointer} />
    <View accessibilityRole="radiogroup" accessibilityLabel="Choose a theme" style={g.themePopoverOptions}>
      {themeOptions.map(option => {
        const selected = name === option.id;
        return <Pressable key={option.id} accessibilityRole="radio" accessibilityLabel={option.label}
          accessibilityState={{ checked: selected }} onHoverIn={() => setHovered(option.id)} onHoverOut={() => setHovered(null)} onFocus={() => setFocused(option.id)} onBlur={() => setFocused(null)} onPress={() => setName(option.id)}
          style={({ pressed }) => [g.themeOption, selected && g.themeOptionSelected, hovered === option.id && g.interactionHover, focused === option.id && g.interactionFocus, pressed && { opacity: 0.75 }]}>
          <View accessible={false} style={[g.themeSwatch, { backgroundColor: themes[option.id].colors.background, borderColor: themes[option.id].colors.primaryAction }]} />
          <Text style={[g.label, { flex: 1, flexShrink: 1, fontSize: 14 }]}>{option.label}</Text>
          <View accessible={false} style={[g.themeCheck, selected && { backgroundColor: theme.colors.primaryAction }]}>
            {selected && <Text style={{ color: theme.colors.primaryActionText, fontSize: 13 }}>✓</Text>}
          </View>
        </Pressable>;
      })}
    </View>
    <JournalBackgroundColor key={name} />
    {!!themeError && <Text accessibilityRole="alert" style={g.errorText}>{themeError}</Text>}
  </View>;
}


function JournalBackgroundColor() {
  const { journalBackground, setJournalBackground, styles: g } = useAppTheme();
  const [input, setInput] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const apply = async (value: string | null) => {
    setBusy(true);
    setError("");
    try {
      const color = value?.trim();
      await setJournalBackground(color == null ? null : color.startsWith("#") ? color : "#" + color);
      setInput(undefined);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not save the journal color.");
    } finally {
      setBusy(false);
    }
  };
  return <View style={{ gap: 5, padding: 6 }}>
    <Text style={g.label}>Journal background</Text>
    <View style={{ flexDirection: "row", gap: 6, alignItems: "center" }}>
      <View accessible={false} style={[g.themeSwatch, { backgroundColor: journalBackground }]} />
      <TextInput accessibilityLabel="Journal background hex color" value={input ?? journalBackground}
        onChangeText={setInput} editable={!busy} maxLength={7} autoCapitalize="none" autoCorrect={false}
        onSubmitEditing={() => { if (!busy) void apply(input ?? journalBackground); }}
        style={[g.input, { flex: 1, paddingHorizontal: 6 }]} />
      <Pressable accessibilityRole="button" style={g.outlineButton} disabled={busy || input === undefined}
        onPress={() => { void apply(input ?? journalBackground); }}>
        <Text style={g.label}>Apply</Text>
      </Pressable>
    </View>
    <Pressable accessibilityRole="button" disabled={busy} onPress={() => { void apply(null); }}>
      <Text style={g.label}>Use calendar color</Text>
    </Pressable>
    {!!error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
  </View>;
}
