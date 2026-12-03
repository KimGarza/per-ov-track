import { useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Redirect, router } from 'expo-router';
import { useAuth } from '@/src/providers/AuthProvider';
import { useSubscription } from '@/src/providers/SubscriptionProvider';
import { useSync } from '@/src/providers/SyncProvider';
import { saveDraft } from '@/src/services/sync/engine';
import { useCycleData } from '@/components/CycleDataProvider';
import { CycleProfile } from '@/components/CycleProfile';
import { useAppTheme } from '@/components/ThemeProvider';
import { Text } from '@/components/Themed';
import { ActionButton } from '@/components/ActionButton';
export default function CycleIntro() {
  const { profile } = useAuth();
  const { status } = useSubscription();
  const { store } = useSync();
  const { ready, cloudChecked, onboarding, error } = useCycleData();
  const { styles: g } = useAppTheme();
  const [busy, setBusy] = useState(false);
  const done = () => router.replace('/subscribe');
  if (onboarding.completed || onboarding.questionnaireStatus === 'skipped' || store?.drafts?.['cycle-intro-skipped'] || status === 'locked' || status === 'error') return <Redirect href="/subscribe" />;
  const loading = !ready || !cloudChecked || status === 'loading';
  return <SafeAreaView style={g.screen}><ScrollView contentContainerStyle={[g.content, { maxWidth: 560 }]} keyboardShouldPersistTaps="handled">
    {loading ? <View style={[g.card, g.stack]}><Text style={g.heading}>Your cycle profile is optional</Text><ActivityIndicator accessibilityLabel="Checking your saved cycle profile" /><Text style={g.body}>{error || 'Checking your saved answers before asking anything again…'}</Text><ActionButton disabled={busy} onPress={() => { setBusy(true); const remember = profile?.sub && store ? saveDraft(profile.sub, 'cycle-intro-skipped', { skipped: true }, null) : Promise.resolve(); void remember.catch(() => {}).finally(done); }}>Skip for now</ActionButton></View> : <CycleProfile onDone={done} />}
  </ScrollView></SafeAreaView>;
}
