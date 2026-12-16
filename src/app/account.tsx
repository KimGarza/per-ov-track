import { LegalContent } from "@/components/LegalContent";
import { useCallback, useRef, useState } from "react";
import { Redirect } from "expo-router";
import { ScrollView } from "react-native";
import { AccountContent } from "@/components/AccountContent";
import { useAppTheme } from "@/components/ThemeProvider";
import { ActionButton } from "@/components/ActionButton";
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
  return (
    <PanelNavigationGuard.Provider value={registerGuard}>
      <ScrollView style={g.screen} contentContainerStyle={g.content}>
        {section !== "account" && (
          <ActionButton
            onPress={() => {
              if (guard.current) return guard.current();
              setSection(
                section === "password" || section === "delete-account"
                  ? "account-options"
                  : "account",
              );
            }}
          >
            ‹ Back
          </ActionButton>
        )}
        {section === "privacy" || section === "terms" ? (
          <LegalContent terms={section === "terms"} />
        ) : (
          <AccountContent allowProfileEdits={termsAccepted} section={section} onNavigate={setSection} />
        )}
      </ScrollView>
    </PanelNavigationGuard.Provider>
  );
}
