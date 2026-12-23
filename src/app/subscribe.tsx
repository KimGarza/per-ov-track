import { CalendarGrid } from "@/components/CalendarGrid";
import { useToday } from "@/components/useToday";
import { parseDate } from "@/utils/cycle";
import { useState } from 'react';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/Themed';
import { ActionButton } from '@/components/ActionButton';
import { ModalCloseButton } from '@/components/ModalCloseButton';
import { useAuth } from '@/src/providers/AuthProvider';
import { BillingContent } from '@/components/BillingContent';
import { useAppTheme } from '@/components/ThemeProvider';
import { useSubscriptionPreviewShortcut } from "@/hooks/useSubscriptionPreviewShortcut";
import { useSubscription } from '@/src/providers/SubscriptionProvider';
export default function SubscribeScreen() {
  const { theme, styles: g } = useAppTheme();
  const { signOut, session } = useAuth();
  const paywallPreview = useSubscriptionPreviewShortcut(session?.journalLogin);
  const { status, access, canEnter, chooseLater, refresh, dismissDevPaywall } = useSubscription();
  const { plans } = useLocalSearchParams<{ plans?: string }>();
  const today = useToday();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [exitRequested, setExitRequested] = useState(false);
  if (canEnter && (plans !== '1' || exitRequested)) return <Redirect href="/(tabs)" />;
  const free = status === 'active' && access?.active === true && access.accessKind === 'free';
  const blocked = status === 'locked' || (status === 'active' && !free && !canEnter);
  return (
    <SafeAreaView style={g.screen}>
      {blocked && (
        <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ pointerEvents: "none", position: "absolute", inset: 0, padding: 18 }}>
          <View style={g.card}>
            <Text style={g.heading}>{parseDate(today).toLocaleDateString(undefined, { month: "long", year: "numeric" })}</Text>
            <CalendarGrid month={parseDate(today)} today={today} days={{}} onSelect={() => {}} />
          </View>
        </View>
      )}
      <ScrollView style={blocked ? { backgroundColor: theme.colors.overlay } : undefined} contentContainerStyle={[g.content, { maxWidth: 520, flexGrow: blocked ? 1 : undefined, justifyContent: blocked ? "center" : undefined }]} >
        <View style={[g.card, g.stack]}>
          {dismissDevPaywall ? <View style={{ flexDirection: "row", alignItems: "center", gap: theme.spacing.sm }}>
            <Text accessibilityRole="header" style={[g.heading, { flex: 1 }]}>Choose your plan</Text>
            <ModalCloseButton label="Close paywall" onPress={() => {
              dismissDevPaywall();
              setExitRequested(true);
            }} />
          </View> : <Text accessibilityRole="header" style={g.heading}>Choose your plan</Text>}
          {status === 'loading' ? (
            <ActivityIndicator color={theme.colors.primaryAction} accessibilityLabel="Checking access" />
          ) : (
            <>
              <Text style={g.body}>
                {status === 'error'
                  ? 'We couldn’t check your access. Try again to continue.'
                  : free
                    ? 'You have 72 hours of free access. You won’t be charged unless you choose a plan.'
                    : access?.subscriptionActive
                      ? 'Your subscription includes full access to Crimson Rhythm.'
                      : 'An active subscription is needed to continue using Crimson Rhythm.'}
              </Text>
              {free && access?.freeAccessEndsAt && (
                <Text style={g.caption}>
                  Free access ends{' '}
                  {new Date(access.freeAccessEndsAt).toLocaleString()}.
                </Text>
              )}
              <BillingContent paywall paywallPreview={paywallPreview} trialOption={free ? (
                <View style={g.planOption}>
                  <Text style={g.sectionHeading}>Free 3-Day Trial</Text>
                  <ActionButton variant="primary" disabled={busy} onPress={() => {
                    setBusy(true);
                    setError('');
                    void chooseLater()
                      .then(() => router.replace('/(tabs)'))
                      .catch(() => setError('Could not confirm access. Please try again.'))
                      .finally(() => setBusy(false));
                  }}>Continue to app</ActionButton>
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
              {!!error && (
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
