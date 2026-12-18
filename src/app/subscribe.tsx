import { CalendarGrid } from "@/components/CalendarGrid";
import { useToday } from "@/components/useToday";
import { parseDate } from "@/utils/cycle";
import { useEffect, useState } from 'react';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/Themed';
import { ActionButton } from '@/components/ActionButton';
import { useAuth } from '@/src/providers/AuthProvider';
import { LegalLinks } from "@/components/LegalContent";
import { BillingContent } from '@/components/BillingContent';
import { useAppTheme } from '@/components/ThemeProvider';
import { useSubscription } from '@/src/providers/SubscriptionProvider';
export default function SubscribeScreen() {
  const { theme, styles: g } = useAppTheme();
  const { session, signOut } = useAuth();
  const { status, access, canEnter, chooseLater, refresh } = useSubscription();
  const { plans } = useLocalSearchParams<{ plans?: string }>();
  const today = useToday();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState(false);
  useEffect(() => {
    if (Platform.OS !== "web" || !session || !(process.env.EXPO_PUBLIC_APP_ENV === "dev" ||
      (__DEV__ && !process.env.EXPO_PUBLIC_APP_ENV))) return;
    let presses = 0;
    let previous = 0;
    const handle = (event: KeyboardEvent) => {
      if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey ||
        event.code !== "Space" || event.repeat) return;
      event.preventDefault();
      const now = performance.now();
      presses = now - previous > 1200 ? 1 : presses + 1;
      previous = now;
      if (presses === 3) { setPreview(true); presses = 0; }
    };
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, [session]);
  if (canEnter && plans !== '1') return <Redirect href="/(tabs)" />;
  const free = status === 'active' && access?.accessKind === 'free';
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
              <BillingContent paywall previewMode={preview} />
              {free && (
                <ActionButton
                  variant="quiet"
                  disabled={busy}
                  onPress={() => {
                    setBusy(true);
                    setError('');
                    void chooseLater()
                      .then(() => router.replace('/(tabs)'))
                      .catch(() =>
                        setError('Could not confirm access. Please try again.'),
                      )
                      .finally(() => setBusy(false));
                  }}
                >
                  Choose later
                </ActionButton>
              )}
              {canEnter && (
                <ActionButton onPress={() => router.replace('/(tabs)')}>
                  Back to app
                </ActionButton>
              )}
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
          <ActionButton variant="quiet" onPress={() => router.push('/account')}>
            My Account &amp; Privacy
          </ActionButton>
          <ActionButton onPress={() => router.push('/support')}>
            Help &amp; Support
          </ActionButton>
          <ActionButton
            variant="quiet"
            onPress={() => {
              void signOut();
            }}
          >
            Sign out
          </ActionButton>
          <LegalLinks />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
