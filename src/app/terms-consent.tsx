import { HistoryModal } from "@/components/HistoryModal";
import { userError } from "@/src/services/diagnostics";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Text } from "@/components/Themed";
import { LegalViewer } from "@/components/LegalPage";
import { ActionButton } from "@/components/ActionButton";
import { useAppTheme } from "@/components/ThemeProvider";
import { usePublishedTerms } from "@/src/services/publishedTerms";
import { ApiError } from "@/src/services/api";
import { useAuth } from "@/src/providers/AuthProvider";
export default function TermsConsent() {
  const { styles: g, theme } = useAppTheme();
  const { acceptTerms, signOut, termsUpdateRequired } = useAuth();
  const { document, error: documentError, retry } = usePublishedTerms();
  const [agreedVersion, setAgreedVersion] = useState<string>(),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [reading, setReading] = useState(false);
  const agreed = !!document && agreedVersion === document.version;
  return (
    <SafeAreaView style={g.screen}>
      {document && reading && (
        <HistoryModal visible animationType="none" onRequestClose={() => setReading(false)}>
          <LegalViewer terms document={document} onBack={() => setReading(false)} />
        </HistoryModal>
      )}
      <ScrollView
        contentContainerStyle={[
          g.content,
          { flexGrow: 1, justifyContent: "center" },
        ]}
      >
        <View
          style={[
            g.card,
            { gap: 16, width: "100%", maxWidth: 560, alignSelf: "center" },
          ]}
        >
          <Text accessibilityRole="header" style={g.heading}>
            {termsUpdateRequired ? "The Terms of Service have changed" : "Before you continue"}
          </Text>
          <Text style={g.body}>
            {termsUpdateRequired
              ? "Please read and accept the updated terms to continue."
              : "Please review and accept the Terms of Service to finish setting up your account."}
          </Text>
          <View>
          <Pressable
            accessibilityRole="link"
            disabled={!document}
            onPress={() => setReading(true)}
            style={g.textAction}
          >
            <Text style={g.linkText}>Terms and Conditions</Text>
          </Pressable>
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push("/privacy")}
            style={g.textAction}
          >
            <Text style={g.linkText}>Privacy Policy</Text>
          </Pressable>
          </View>
          {documentError && <ActionButton onPress={retry}>Reload Terms of Service</ActionButton>}
          {!document && !documentError && <Text style={g.caption}>Loading Terms of Service…</Text>}
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: agreed }}
            disabled={busy || !document}
            onPress={() => setAgreedVersion(agreed ? undefined : document?.version)}
            style={[g.choiceRow, { justifyContent: "flex-start" }]}
          >
            <Text style={{ fontSize: 22, color: theme.colors.rose }}>
              {agreed ? "☑" : "☐"}
            </Text>
            <Text style={[g.body, { flex: 1 }]}>
              I agree to the Terms and Conditions.
            </Text>
          </Pressable>
          {!!error && (
            <Text accessibilityRole="alert" style={g.errorText}>
              {error}
            </Text>
          )}
          <ActionButton variant="quiet" disabled={busy} onPress={() => router.push("/account")}>
            My Account &amp; Privacy
          </ActionButton>
          <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: termsUpdateRequired ? "flex-end" : "space-between", gap: theme.spacing.sm }}>
          <ActionButton
            disabled={busy}
            onPress={() => {
              void signOut().then(() => router.replace("/welcome"));
            }}
          >
            Sign out
          </ActionButton>
          <ActionButton
            variant="primary"
            disabled={!agreed || busy}
            onPress={() => {
              if (!document) return;
              setBusy(true);
              setError("");
              void acceptTerms(document.version)
                .then(() => router.replace("/"))
                .catch((e) => {
                  if (e instanceof ApiError && e.status === 409) {
                    setAgreedVersion(undefined);
                    retry();
                    setError("The terms changed while you were reading. Review the latest version and try again.");
                  } else {
                    setError(userError(e, "Could not save your agreement. Please try again."));
                  }
                })
                .finally(() => setBusy(false));
            }}
          >
            {busy ? "Saving…" : "I agree and continue"}
          </ActionButton>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

