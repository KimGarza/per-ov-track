import { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { AuthButton } from './AuthButton';
import { useAppTheme } from './ThemeProvider';

const confirmationPhrase = 'DELETE ALL DEV USERS';

export function DevAccountReset() {
  const { styles, theme } = useAppTheme();
  const [visible, setVisible] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [phrase, setPhrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    if (!__DEV__ || !['localhost', '127.0.0.1'].includes(window.location.hostname)) return;
    let presses = 0;
    let lastPress = 0;
    const handleKey = (event: KeyboardEvent) => {
      if (!event.ctrlKey || event.code !== 'Space' || event.repeat) return;
      event.preventDefault();
      const now = Date.now();
      presses = now - lastPress > 1200 ? 1 : presses + 1;
      lastPress = now;
      if (presses === 3) {
        presses = 0;
        setVisible(value => !value);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, []);

  async function reset(action: 'preview' | 'apply') {
    setBusy(true);
    setMessage('');
    try {
      const response = await fetch('http://127.0.0.1:8788/dev/reset-accounts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Crimson-Dev-Reset': '1' },
        body: JSON.stringify({ action, confirmation: phrase }),
      });
      const result = await response.json();
      setMessage(response.ok ? result.output : result.error);
      if (response.ok) {
        setConfirming(action === 'preview');
        setPhrase('');
      }
    } catch {
      setMessage('Dev reset bridge is unavailable. Start npm run dev:reset-bridge -- <AWS_ACCOUNT_ID> in your local terminal.');
    } finally {
      setBusy(false);
    }
  }

  if (!__DEV__ || !visible) return null;
  return (
    <View style={{ gap: 12, padding: 16, backgroundColor: theme.colors.surface }}>
      <Text style={styles.heading}>Dev account reset</Text>
      <Text style={styles.body}>Permanently deletes all dev accounts and account-owned data using the normal deletion flow.</Text>
      <AuthButton label="Delete all dev users" disabled={busy} onPress={() => void reset('preview')} />
      {confirming && (
        <>
          <Text style={styles.body}>Type {confirmationPhrase} to confirm.</Text>
          <TextInput accessibilityLabel="Confirm dev account reset" value={phrase}
            onChangeText={setPhrase} editable={!busy} autoCapitalize="characters" style={styles.fieldInput} />
          <AuthButton label="Confirm permanent dev deletion" disabled={busy || phrase !== confirmationPhrase}
            onPress={() => void reset('apply')} />
          <AuthButton label="Cancel" disabled={busy} onPress={() => { setConfirming(false); setPhrase(''); }} />
        </>
      )}
      {busy && <Text accessibilityLiveRegion="polite" style={styles.body}>Working on the dev reset…</Text>}
      {!!message && <Text accessibilityLiveRegion="polite" style={styles.body}>{message}</Text>}
    </View>
  );
}
