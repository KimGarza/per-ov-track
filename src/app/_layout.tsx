import { defaultStyles, defaultTheme } from "@/constants/Theme";
import { reportError } from "@/src/services/diagnostics";
import { entryRoute } from "@/src/services/entryRoute";
import type { ErrorBoundaryProps } from "expo-router";
import { SyncProvider } from "@/src/providers/SyncProvider";
import {
  SubscriptionProvider,
  useSubscription,
} from "@/src/providers/SubscriptionProvider";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { StatusBar } from "expo-status-bar";
import { useFonts } from "expo-font";
import { Stack, DefaultTheme, ThemeProvider } from "expo-router";
import { AuthProvider, useAuth } from "@/src/providers/AuthProvider";
import { ActivityIndicator, View, Text, Pressable } from "react-native";
import { AccountPreferencesSync } from "@/components/AccountPreferencesSync";
import { CycleDataProvider } from "@/components/CycleDataProvider";
import { FaithBackdrop } from "@/components/FaithBackdrop";
import { AppThemeProvider, useAppTheme } from "@/components/ThemeProvider";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import "react-native-reanimated";

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  useEffect(() => {
    reportError("screen-render", error);
  }, [error]);
  return (
    <View style={[defaultStyles.screen, defaultStyles.stack, {
      justifyContent: "center",
      padding: defaultTheme.spacing.lg,
    }]}>
      <Text style={defaultStyles.body}>
        Could not open this screen. Please try again.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          void retry();
        }}
        style={defaultStyles.button}
      >
        <Text style={defaultStyles.buttonText}>Try again</Text>
      </Pressable>
    </View>
  );
}

export const unstable_settings = {
  // Deep links return through the normal authentication/access entry route.
  anchor: "index",
};

// Prevent the splash screen from auto-hiding before asset loading is complete.
SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const [loaded, error] = useFonts({
    Allura: require("../../assets/fonts/Allura.ttf"),
    PatrickHand: require("../../assets/fonts/PatrickHand.ttf"),
    Kalam: require("../../assets/fonts/Kalam-Regular.ttf"),
    DancingScript: require("../../assets/fonts/DancingScript.ttf"),
    SpaceMono: require("../../assets/fonts/SpaceMono-Regular.ttf"),
    CormorantGaramond: require("../../assets/fonts/CormorantGaramond.ttf"),
  });

  // Expo Router uses Error Boundaries to catch errors in the navigation tree.
  useEffect(() => {
    if (error) throw error;
  }, [error]);

  useEffect(() => {
    if (loaded) {
      SplashScreen.hideAsync();
    }
  }, [loaded]);

  if (!loaded) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AuthProvider>
        <AppThemeProvider>
          <AccountApp />
        </AppThemeProvider>
      </AuthProvider>
    </GestureHandlerRootView>
  );
}

function AccountApp() {
  const { profile } = useAuth();
  return (
    <SubscriptionProvider key={profile?.sub ?? "signed-out"}>
      <SyncProvider>
        <AccountPreferencesSync />
        <CycleDataProvider>
          <RootLayoutNav />
        </CycleDataProvider>
      </SyncProvider>
    </SubscriptionProvider>
  );
}

function RootLayoutNav() {
  const { name, theme } = useAppTheme();
  const textured = name === "grace";
  const { ready, session, termsAccepted, accountPending } = useAuth();
  const { canEnter } = useSubscription();
  const destination = entryRoute({ session, termsAccepted, accountPending });
  const accountReady = destination === "subscribe";
  if (!ready)
    return (
      <View style={[defaultStyles.screen, { justifyContent: "center" }]}>
        <ActivityIndicator color={defaultTheme.colors.primaryAction} />
      </View>
    );

  return (
    <ThemeProvider
      value={{
        ...DefaultTheme,
        colors: {
          ...DefaultTheme.colors,
          background: textured ? "transparent" : theme.colors.background,
          card: theme.colors.surface,
          text: theme.colors.text,
          primary: theme.colors.rose,
          border: theme.colors.border,
          notification: theme.colors.danger,
        },
      }}
    >
      <StatusBar style={theme.statusBar} />
      <View style={{ flex: 1 }}>
        {textured && <FaithBackdrop />}
        <Stack screenOptions={{ headerShown: false, orientation: "portrait", ...(textured ? { contentStyle: { backgroundColor: "transparent" } } : {}) }}>
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen name="delete-data" options={{ title: "Delete your data" }} />
          <Stack.Screen name="privacy" options={{ title: "Privacy policy" }} />
          <Stack.Screen name="consumer-health-privacy" options={{ title: "Consumer Health Data Privacy Policy" }} />
          <Stack.Screen name="terms" options={{ title: "Terms of Use" }} />
          <Stack.Screen
            name="delete-account"
            options={{ title: "Account deletion" }}
          />
          <Stack.Protected guard={accountReady && canEnter} redirectTo={destination}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false, orientation: "default" }} />
            <Stack.Screen
              name="cloud-check"
              options={{ title: "Cloud connection test" }}
            />
          </Stack.Protected>
          <Stack.Protected guard={destination === "preferred-name"} redirectTo={destination}>
            <Stack.Screen name="preferred-name" options={{ headerShown: false }} />
          </Stack.Protected>
          <Stack.Protected guard={accountReady} redirectTo={destination}>
            <Stack.Screen name="cycle-intro" options={{ headerShown: false }} />
            <Stack.Screen name="subscribe" options={{ headerShown: false }} />
            <Stack.Screen name="support" options={{ title: "Help & Support" }} />
          </Stack.Protected>
          <Stack.Protected guard={!!session && !accountPending} redirectTo={destination}>
            <Stack.Screen name="account" options={{ title: "My Account" }} />
            <Stack.Screen name="support-admin" options={{ title: "Admin page" }} />
          </Stack.Protected>
          <Stack.Protected guard={destination === "terms-consent"} redirectTo={destination}>
            <Stack.Screen name="terms-consent" options={{ headerShown: false, animation: "fade" }} />
          </Stack.Protected>
          <Stack.Protected guard={destination === "account-check"} redirectTo={destination}>
            <Stack.Screen name="account-check" options={{ headerShown: false }} />
          </Stack.Protected>
          <Stack.Protected guard={!session} redirectTo={destination}>
            <Stack.Screen name="sign-in" options={{ headerShown: false, animation: "fade" }} />
            <Stack.Screen name="sign-up" options={{ headerShown: false, animation: "fade" }} />
            <Stack.Screen name="verify-email" options={{ headerShown: false }} />
            <Stack.Screen
              name="forgot-password"
              options={{ headerShown: false }}
            />
            <Stack.Screen
              name="reset-password"
              options={{ headerShown: false }}
            />
            <Stack.Screen name="welcome" options={{ headerShown: false, animation: "fade" }} />
          </Stack.Protected>
          <Stack.Screen name="auth/callback" options={{ headerShown: false, animation: "fade" }} />
          <Stack.Protected guard={accountReady && canEnter} redirectTo={destination}>
            <Stack.Screen name="modal" options={{ presentation: "modal" }} />
          </Stack.Protected>
        </Stack>
      </View>
    </ThemeProvider>
  );
}
