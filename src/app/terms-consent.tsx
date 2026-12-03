import { userError } from "@/src/services/diagnostics";
import { router } from "expo-router";
import { useState } from "react";
import { Pressable, ScrollView, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Text } from "@/components/Themed";
import { ActionButton } from "@/components/ActionButton";
import { useAppTheme } from "@/components/ThemeProvider";
import { useAuth } from "@/src/providers/AuthProvider";
export default function TermsConsent() {
  const { styles: g, theme } = useAppTheme();
  const { acceptTerms, signOut } = useAuth();
  const [agreed, setAgreed] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  return (
    <SafeAreaView style={g.screen}>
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
            Before you continue
          </Text>
          <Text style={g.body}>
            Please review and agree to the current Terms and Conditions to use
            Crimson Rhythm. This applies to every account, including accounts
            created before this requirement.
          </Text>
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push("/terms")}
            style={g.textAction}
          >
            <Text style={g.linkText}>Read Terms and Conditions</Text>
          </Pressable>
          <Pressable
            accessibilityRole="link"
            onPress={() => router.push("/privacy")}
            style={g.textAction}
          >
            <Text style={g.linkText}>Read Privacy Policy</Text>
          </Pressable>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: agreed }}
            disabled={busy}
            onPress={() => setAgreed((v) => !v)}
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
          <ActionButton
            variant="primary"
            disabled={!agreed || busy}
            onPress={() => {
              setBusy(true);
              setError("");
              void acceptTerms()
                .then(() => router.replace("/"))
                .catch((e) =>
                  setError(
                    userError(
                      e,
                      "Could not save your agreement. Please try again.",
                    ),
                  ),
                )
                .finally(() => setBusy(false));
            }}
          >
            {busy ? "Saving…" : "I agree and continue"}
          </ActionButton>
          <ActionButton
            disabled={busy}
            onPress={() => {
              void signOut().then(() => router.replace("/welcome"));
            }}
          >
            Sign out
          </ActionButton>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
