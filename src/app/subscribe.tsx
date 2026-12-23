import { useState } from 'react';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/Themed';
import { ActionButton } from '@/components/ActionButton';
import { useAuth } from '@/src/providers/AuthProvider';
import { useDevShortcut } from "@/hooks/useDevShortcut";
import { BillingContent } from '@/components/BillingContent';
import { useAppTheme } from '@/components/ThemeProvider';
import { ApiError } from "@/src/services/api";
import { useSubscription } from '@/src/providers/SubscriptionProvider';
export default function SubscribeScreen() {
  const { theme, styles: g } = useAppTheme();
  const { signOut } = useAuth();
  const previewShortcut = useDevShortcut();
  const { status, access, canEnter, chooseLater, refresh } = useSubscription();
  const { plans } = useLocalSearchParams<{ plans?: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  if (canEnter && plans !== '1') return <Redirect href="/(tabs)/calendar" />;
  const free = status === 'active' && access?.active === true && access.accessKind === 'free';
  const blocked = status === 'locked' || status === 'error';
  const continueTrial = async () => {
    setBusy(true);
    setError('');
    try {
      await chooseLater();
      router.replace('/(tabs)/calendar');
    } catch (failure) {
      if (!(failure instanceof ApiError && failure.status === 402)) {
        setError('Could not confirm access. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <SafeAreaView style={g.screen} {...previewShortcut.tapProps}>
      <ScrollView {...previewShortcut.tapProps} contentContainerStyle={[g.content, { maxWidth: 520, flexGrow: blocked ? 1 : undefined, justifyContent: blocked ? "center" : undefined }]} >
        <View style={[g.card, g.stack]} {...previewShortcut.tapProps}>
          <Text accessibilityRole="header" style={g.heading}>
            Choose your plan
          </Text>
          {status === 'loading' ? (
            <ActivityIndicator color={theme.colors.primaryAction} accessibilityLabel="Checking access" />
          ) : (
            <>
              <Text style={g.body}>
                {status === 'error'
                  ? 'We couldn’t check your access. Try again to continue.'
                  : free
                    ? 'You have 72 hours of free access. You won’t be charged unless you choose a plan.'
                    : status === 'active' && access?.subscriptionActive
                      ? 'Your subscription includes full access to Crimson Rhythm.'
                      : access?.freeAccessEndsAt
                        ? 'Your free access has ended. Choose a plan to continue tracking.'
                        : 'Choose a plan to continue tracking with Crimson Rhythm.'}
              </Text>
              {free && access?.freeAccessEndsAt && (
                <Text style={g.caption}>
                  Free access ends{' '}
                  {new Date(access.freeAccessEndsAt).toLocaleString()}.
                </Text>
              )}
              <BillingContent paywall previewShortcut={previewShortcut} trialOption={free ? (
                <View style={g.planOption}>
                  <Text style={g.sectionHeading}>Free 3-Day Trial</Text>
                  <ActionButton variant="primary" disabled={busy} onPress={() => { void continueTrial(); }}>
                    Continue to app
                  </ActionButton>
                </View>
              ) : undefined} />
              {status === 'error' && (
                <ActionButton
                  onPress={() => {
                    void refresh();
                  }}
                >
                  Try again
                </ActionButton>
              )}
              {free && !!error && (
                <Text accessibilityRole="alert" style={g.errorText}>
                  {error}
                </Text>
              )}
            </>
          )}
          <View style={{ gap: 8, marginTop: theme.spacing.md }}>
            <ActionButton variant="outline" style={{ alignSelf: "stretch" }} onPress={() => router.push('/account')}>
              My Account &amp; Privacy
            </ActionButton>
            <ActionButton variant="outline" style={{ alignSelf: "stretch" }} onPress={() => router.push('/support')}>
              Help &amp; Support
            </ActionButton>
            <ActionButton variant="primary" style={{ alignSelf: "stretch" }} onPress={() => { void signOut(); }}>
              Sign out
            </ActionButton>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: theme.spacing.md }}>
            <Text accessibilityRole="link" style={g.linkText} onPress={() => router.push("/terms")}>Terms of Service</Text>
            <Text accessibilityRole="link" style={g.linkText} onPress={() => router.push("/privacy")}>Privacy Policy</Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
