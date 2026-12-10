import { LegalContent } from "@/components/LegalContent";
import { useState } from "react";
import { Redirect } from "expo-router";
import { ScrollView } from "react-native";
import { AccountContent } from "@/components/AccountContent";
import { useAppTheme } from "@/components/ThemeProvider";
import { ActionButton } from "@/components/ActionButton";
import { useSubscription } from "@/src/providers/SubscriptionProvider";
export default function AccountScreen() {
  const { canEnter } = useSubscription();
  const { styles: g } = useAppTheme();
  const [section, setSection] = useState<
    "account" | "account-options" | "password" | "delete-account" | "privacy" | "terms"
  >("account");
  if (canEnter) return <Redirect href="/(tabs)?panel=account" />;
  return (
    <ScrollView style={g.screen} contentContainerStyle={g.content}>
      {section !== "account" && (
        <ActionButton
          onPress={() =>
            setSection(
              section === "password" || section === "delete-account"
                ? "account-options"
                : "account",
            )
          }
        >
          ‹ Back
        </ActionButton>
      )}
      {section === "privacy" || section === "terms" ? (
        <>
          <LegalContent terms={section === "terms"} />
        </>
      ) : (
        <AccountContent section={section} onNavigate={setSection} />
      )}
    </ScrollView>
  );
}
