import { isSupportAdmin } from "@/constants/SupportAdmin";
import { useEffect, useState } from 'react';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Animated, PanResponder, Platform, ScrollView, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { ModalCloseButton } from '@/components/ModalCloseButton';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/Themed';
import { ActionButton } from '@/components/ActionButton';
import { useAuth } from '@/src/providers/AuthProvider';
import { useDevShortcut } from "@/hooks/useDevShortcut";
import { BillingContent } from '@/components/BillingContent';
import { useAppTheme } from '@/components/ThemeProvider';
import { ApiError } from "@/src/services/api";
import { hasFreeAccess } from '@/src/services/subscriptionAccess';
import { useSubscription } from '@/src/providers/SubscriptionProvider';
export default function SubscribeScreen() {
  const { theme, styles: g } = useAppTheme();
  const { session, signOut, profile } = useAuth();
  const previewShortcut = useDevShortcut(Platform.OS === "web");
  const { status, access, canEnter, chooseLater, refresh } = useSubscription();
  const { plans } = useLocalSearchParams<{ plans?: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const subject = session?.accountSubject;
  const welcomeKey = subject && status === 'active' && hasFreeAccess(access) && !access?.planPromptSeen && plans !== '1'
    ? `crimson.about.dismissed.${subject}` : undefined;
  const [checkedWelcome, setCheckedWelcome] = useState<{ key: string; show: boolean }>();
  useEffect(() => {
    if (!welcomeKey) return;
    let current = true;
    void AsyncStorage.getItem(welcomeKey).then(value => {
      if (current) setCheckedWelcome({ key: welcomeKey, show: value !== '1' });
    }).catch(() => {
      if (current) setCheckedWelcome({ key: welcomeKey, show: false });
    });
    return () => { current = false; };
  }, [welcomeKey]);
  if (welcomeKey && checkedWelcome?.key !== welcomeKey) {
    return <SafeAreaView style={[g.screen, { justifyContent: 'center' }]}>
      <ActivityIndicator color={theme.colors.primaryAction} accessibilityLabel="Loading welcome" />
    </SafeAreaView>;
  }
  if (welcomeKey && checkedWelcome?.show) {
    return <AboutCrimsonRhythm onDismiss={() => {
      setCheckedWelcome({ key: welcomeKey, show: false });
      void AsyncStorage.setItem(welcomeKey, '1').catch(() => {});
    }} />;
  }
  if (canEnter && plans !== '1') return <Redirect href="/(tabs)/calendar" />;
  const free = status === 'active' && hasFreeAccess(access);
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
                  ? 'Subscription verification is temporarily unavailable. You can still view plans below.'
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
          <View style={{ gap: theme.spacing.sm, marginTop: theme.spacing.lg }}>
            <ActionButton variant="outline" style={{ alignSelf: "stretch" }} onPress={() => router.push('/account')}>
              My Account &amp; Privacy
            </ActionButton>
            <ActionButton variant="outline" style={{ alignSelf: "stretch" }} onPress={() => router.push('/support')}>
              Help &amp; Support
            </ActionButton>
            {isSupportAdmin(profile) && (
              <ActionButton variant="outline" onPress={() => router.push('/support-admin')}>
                Admin page
              </ActionButton>
            )}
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

function AboutCrimsonRhythm({ onDismiss }: { onDismiss: () => void }) {
  const { styles: g } = useAppTheme();
  const [offset] = useState(() => new Animated.Value(0));
  const dismiss = () => Animated.timing(offset, { toValue: 440, duration: 220, useNativeDriver: true })
    .start(({ finished }) => { if (finished) onDismiss(); });
  const swipe = PanResponder.create({
    onMoveShouldSetPanResponder: (_, gesture) => Math.abs(gesture.dy) > 10 && Math.abs(gesture.dx) < gesture.dy,
    onPanResponderMove: (_, gesture) => offset.setValue(Math.max(0, gesture.dy)),
    onPanResponderRelease: (_, gesture) => {
      if (gesture.dy > 70) dismiss();
      else Animated.spring(offset, { toValue: 0, useNativeDriver: true }).start();
    },
    onPanResponderTerminate: () => Animated.spring(offset, { toValue: 0, useNativeDriver: true }).start(),
  });
  return <SafeAreaView style={[g.screen, { justifyContent: 'center', padding: 16 }]}>
    <Animated.View {...swipe.panHandlers} style={[g.card, g.stack, { maxWidth: 520, width: '100%', alignSelf: 'center', transform: [{ translateY: offset }] }]}>
      <View style={{ alignSelf: 'flex-end' }}><ModalCloseButton label="Close welcome" onPress={dismiss} /></View>
      <Text accessibilityRole="header" style={g.heading}>Welcome to Crimson Rhythm ♡</Text>
      <Text style={g.body}>Simple period tracking with a little 2010s charm.</Text>
      <Text style={g.body}>A cute calendar, a monthly plan around $2, and reminders only if you turn them on.</Text>
      <Text style={g.body}>More themes to come! Feedback welcome.</Text>
      <ActionButton variant="primary" onPress={dismiss}>Continue</ActionButton>
    </Animated.View>
  </SafeAreaView>;
}
