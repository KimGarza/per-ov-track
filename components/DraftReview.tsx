import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from './Themed';
import { ActionButton } from './ActionButton';
import { useAppTheme } from './ThemeProvider';
export function DraftReview({ draft, children }: { draft: { conflicted: boolean; reset: () => Promise<void>; keepDraft: () => Promise<void> }; children: ReactNode }) {
  const { styles: g } = useAppTheme();
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  if (!draft.conflicted) return null;
  const run = (f: () => Promise<void>) => { setBusy(true); void f().catch(() => setError('Your choice could not be saved. Your draft is still here.')).finally(() => setBusy(false)); };
  return <View style={[g.card, g.stack]}><Text accessibilityRole="alert" style={g.body}>The saved version changed while you were editing. Your draft is preserved.</Text><Text style={g.label}>Updated saved version</Text>{children}<ActionButton disabled={busy} onPress={() => run(draft.reset)}>Use the updated saved version</ActionButton><ActionButton disabled={busy} onPress={() => run(draft.keepDraft)}>Keep my draft after reviewing</ActionButton>{!!error && <Text style={g.errorText}>{error}</Text>}</View>;
}
