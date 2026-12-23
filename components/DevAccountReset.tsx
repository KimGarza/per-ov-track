import { ThemedInput } from "./ThemedInput";
import { useState } from 'react';
import Constants from 'expo-constants';
import { Platform, Text, View } from 'react-native';
import { AuthButton } from './AuthButton';
import { useAppTheme } from './ThemeProvider';

const confirmationPhrase = 'DELETE ALL DEV USERS';

export function DevAccountReset() {
  const { styles, theme } = useAppTheme();
  const [confirming, setConfirming] = useState(false);
  const [phrase, setPhrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function reset() {
    setBusy(true);
    setMessage('');
    try {
      const port = Constants.expoConfig?.hostUri?.split(':').at(-1);
      const loopback = Platform.OS === 'web' ? '' : 'http://127.0.0.1:' + (port && /^\d+$/.test(port) ? port : '8081');
      const response = await fetch(loopback + '/dev/reset-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Crimson-Dev-Reset': '1', ...(loopback ? { Origin: loopback } : {}) },
        body: JSON.stringify({ confirmation: phrase }),
      });
      const result = await response.json();
      setMessage(response.ok ? result.output : result.error);
      if (response.ok) {
        setConfirming(false);
        setPhrase('');
      }
    } catch {
      setMessage(Platform.OS === 'web'
        ? 'Restart Expo from the updated checkout, then try again.'
        : 'The reset needs a loopback connection to your Expo server. Use the local Expo browser if the developer device is not forwarded.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 12, padding: 16, backgroundColor: theme.colors.surface }}>
      <Text style={styles.heading}>Dev account reset</Text>
      <Text style={styles.body}>Permanently deletes all dev accounts and account-owned data using the normal deletion flow.</Text>
      <AuthButton label="Delete all users" disabled={busy} onPress={() => { setMessage(''); setConfirming(true); }} />
      {confirming && (
        <>
          <Text style={styles.body}>Type {confirmationPhrase} to confirm.</Text>
          <ThemedInput accessibilityLabel="Confirm dev account reset" value={phrase}
            onChangeText={setPhrase} editable={!busy} autoCapitalize="characters" style={styles.fieldInput} />
          <AuthButton label="Confirm permanent dev deletion" disabled={busy || phrase !== confirmationPhrase}
            onPress={() => void reset()} />
          <AuthButton label="Cancel" disabled={busy} onPress={() => { setConfirming(false); setPhrase(''); }} />
        </>
      )}
      {busy && <Text accessibilityLiveRegion="polite" style={styles.body}>Working on the dev reset…</Text>}
      {!!message && <Text accessibilityLiveRegion="polite" style={styles.body}>{message}</Text>}
    </View>
  );
}
