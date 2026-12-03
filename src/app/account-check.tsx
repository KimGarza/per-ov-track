import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useState } from 'react';
import { Redirect } from 'expo-router';
import { useAuth } from '@/src/providers/AuthProvider';
import { useAppTheme } from '@/components/ThemeProvider';
import { Text } from '@/components/Themed';
import { ActionButton } from '@/components/ActionButton';
export default function AccountCheck() {
  const { accountPending, accountError, retryAccount, signOut } = useAuth();
  const { styles: g } = useAppTheme();
  const [busy, setBusy] = useState(false);
  if (!accountPending) return <Redirect href="/" />;
  return <SafeAreaView style={g.screen}><View style={[g.content, g.stack]}><Text style={g.heading}>Checking your account</Text><Text accessibilityRole="alert" style={g.body}>{accountError || 'Your account setup could not be verified yet.'}</Text><ActionButton disabled={busy} onPress={() => { setBusy(true); void retryAccount().finally(() => setBusy(false)); }}>{busy ? 'Checking…' : 'Try again'}</ActionButton><ActionButton onPress={() => { void signOut(); }}>Sign out</ActionButton></View></SafeAreaView>;
}
