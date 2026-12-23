import { useState } from 'react';
import { Image, Platform, Pressable, Text, View, type GestureResponderEvent } from 'react-native';
import { useAppTheme } from '@/components/ThemeProvider';

type Provider = 'google' | 'apple';
function ProviderIcon({ provider }: { provider: Provider }) {
  if (provider === 'google') {
    return <Image accessibilityLabel="Google" source={require('../assets/images/provider-google.png')} style={{ width: 20, height: 20 }} resizeMode="contain" />;
  }
  return <Image accessibilityLabel="Apple" source={require('../assets/images/provider-apple.png')} style={{ width: 20, height: 24 }} resizeMode="contain" />;
}
export function AuthButton({ label, onPress, primary = false, provider, disabled = false }: {
  label: string; onPress: (event: GestureResponderEvent) => void; primary?: boolean; provider?: Provider; disabled?: boolean;
}) {
  const [focused, setFocused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const { theme, styles } = useAppTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} onPress={onPress} accessibilityState={{ disabled }} onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onHoverIn={() => setHovered(true)} onHoverOut={() => setHovered(false)}
    style={({ pressed }) => [styles.authButton, primary && styles.authButtonPrimary, (hovered || focused) && !disabled && styles.buttonInteraction, !primary && (hovered || focused) && !disabled && { backgroundColor: theme.colors.roseWash }, Platform.OS === "web" && { outlineWidth: 0 }, pressed && { opacity: 0.8 }, disabled && styles.disabled]}>
    <View style={{ minHeight: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: theme.spacing.sm }}>
      {provider && <View style={{ width: 22, alignItems: 'center', justifyContent: 'center' }}><ProviderIcon provider={provider} /></View>}
      <Text style={[styles.authButtonText, primary && styles.authButtonPrimaryText, { flexShrink: 1 }]}>{label}</Text>
    </View>
  </Pressable>;
}
