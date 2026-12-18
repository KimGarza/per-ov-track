import { LegalViewer } from "@/components/LegalPage";
import { useCallback, useRef, useState } from "react";
import { Redirect, router, Stack } from "expo-router";
import { Pressable, ScrollView, Text } from "react-native";
import { AccountContent } from "@/components/AccountContent";
import { useAppTheme } from "@/components/ThemeProvider";
import { PanelNavigationGuard } from "@/components/PanelNavigationGuard";
import { useSubscription } from "@/src/providers/SubscriptionProvider";
import { useAuth } from "@/src/providers/AuthProvider";
export default function AccountScreen() {
  const { canEnter } = useSubscription();
  const { termsAccepted } = useAuth();
  const { styles: g } = useAppTheme();
  const guard = useRef<(() => void) | undefined>(undefined);
  const registerGuard = useCallback((onBlocked: () => void) => {
    guard.current = onBlocked;
    return () => { if (guard.current === onBlocked) guard.current = undefined; };
  }, []);
  const [section, setSection] = useState<
    "account" | "account-options" | "password" | "delete-account" | "privacy" | "terms"
  >("account");
  if (termsAccepted && canEnter) return <Redirect href="/(tabs)?panel=account" />;
  if (section === "privacy" || section === "terms") return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <LegalViewer terms={section === "terms"} onBack={() => setSection("account")} />
    </>
  );
  return (
    <PanelNavigationGuard.Provider value={registerGuard}>
      <ScrollView style={g.screen} contentContainerStyle={g.content}>
        <Stack.Screen options={{
          headerShown: true,
          title: section === "account-options" ? "Account options" : section === "password" ? "Change password" :
            section === "delete-account" ? "Delete account" : "My Account",
          headerLeft: () => <Pressable accessibilityRole="button" accessibilityLabel="Back" hitSlop={12} onPress={() => {
            if (guard.current) return guard.current();
            if (section === "account") {
              if (router.canGoBack()) router.back();
              else router.replace("/");
              return;
            }
            setSection(section === "password" || section === "delete-account" ? "account-options" : "account");
          }}><Text style={[g.label, { fontSize: 24 }]}>←</Text></Pressable>,
        }} />
        <AccountContent allowProfileEdits={termsAccepted} section={section} onNavigate={setSection} />
      </ScrollView>
    </PanelNavigationGuard.Provider>
  );
}
