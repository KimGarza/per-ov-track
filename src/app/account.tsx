import { SurfacePage, backToPreviousScreen } from "@/components/SurfacePage";
import { LegalViewer } from "@/components/LegalPage";
import { useCallback, useRef, useState } from "react";
import { Redirect, router, Stack } from "expo-router";
import { ScrollView, Text } from "react-native";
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
    "account" | "account-options" | "password" | "privacy" | "terms"
  >("account");
  if (termsAccepted && canEnter) return <Redirect href="/(tabs)/calendar?panel=account" />;
  if (section === "privacy" || section === "terms") return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <LegalViewer terms={section === "terms"} onBack={() => setSection("account")} />
    </>
  );
  return (
    <PanelNavigationGuard.Provider value={registerGuard}>
      <SurfacePage onBack={() => {
        if (guard.current) return guard.current();
        if (section === "account") return backToPreviousScreen();
        setSection(section === "password" ? "account-options" : "account");
      }}>
      <ScrollView contentContainerStyle={g.content} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={g.heading}>{section === "account-options" ? "Account options" :
          section === "password" ? "Change password" : "My Account"}</Text>
        <AccountContent allowProfileEdits={termsAccepted} section={section} onNavigate={next => {
          if (next === "delete-account") router.push("/delete-account");
          else setSection(next);
        }} />
      </ScrollView>
      </SurfacePage>
    </PanelNavigationGuard.Provider>
  );
}
