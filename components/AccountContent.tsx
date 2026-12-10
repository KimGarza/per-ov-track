import { userError } from "@/src/services/diagnostics";
import { apiDelete, ApiError } from "@/src/services/api";
import { hasRecentAuthentication } from "@/src/services/auth";
import { useSync, visible } from "@/src/providers/SyncProvider";
import { removeAccountStore } from "@/src/services/sync/engine";
import { ActionButton } from "@/components/ActionButton";
import { useAppTheme } from "@/components/ThemeProvider";
import { useAuth } from "@/src/providers/AuthProvider";
import { createRecoveryAttempt, requestRecoveryCode } from "@/src/services/passwordRecovery";
import { AuthenticationError } from "@/src/services/cognito";
import { passwordRequirements, validPassword } from "@/utils/authValidation";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  Text,
  View,
} from "react-native";
import { AuthErrorNotice, AuthField } from "./AuthForm";

export const avatarChoices = [
  { id: "flower", icon: "✿" },
  { id: "dove", icon: "🕊" },
  { id: "heart", icon: "♡" },
  { id: "cross", icon: "✝" },
  { id: "sun", icon: "☼" },
  { id: "leaf", icon: "❧" },
] as const;
type Avatar = (typeof avatarChoices)[number]["id"];
export function AccountContent({
  section = "account",
  onNavigate,
}: {
  section?: "account" | "account-options" | "password" | "delete-account";
  onNavigate: (
    panel: "privacy" | "terms" | "account-options" | "password" | "delete-account",
  ) => void;
}) {
  const { profile, session, reauthenticate, signOut } = useAuth();
  const { theme, styles: g } = useAppTheme();
  const [showReauthentication, setShowReauthentication] = useState(false);
  const [reauthPassword, setReauthPassword] = useState("");
  const [chooser, setChooser] = useState(false);
  const [message, setMessage] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [busy, setBusy] = useState(false);
  const [recovery] = useState(createRecoveryAttempt);
  const [codeSent, setCodeSent] = useState(false);
  const [code, setCode] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const base = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "");
  const { store, write } = useSync();
  const avatar = (store ? visible(store, "avatar")?.id : "flower") ?? "flower";
  async function saveAvatar(value: Avatar) {
    setBusy(true);
    setMessage("");
    try {
      await write({ avatar: { id: value } });
      setChooser(false);
    } catch (error) {
      setMessage(
        error instanceof AuthenticationError ? error.message : userError(error, "Could not complete this request. Please try again."),
      );
    } finally {
      setBusy(false);
    }
  }
  async function passwordAction() {
    setPasswordError("");
    if (!profile?.email) {
      setPasswordError("No email address is available for password recovery.");
      return;
    }
    if (
      codeSent &&
      (!validPassword(newPassword) || newPassword !== confirmation)
    ) {
      setPasswordError(
        newPassword !== confirmation
          ? "Passwords must match."
          : passwordRequirements,
      );
      return;
    }
    if (codeSent && !/^\d{8}$/.test(code.trim())) {
      setPasswordError("Enter the eight-digit code from your email.");
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      if (!codeSent) {
        await requestRecoveryCode(profile.email);
        setCodeSent(true);
        setMessage("Check your email for the verification code.");
      } else {
        await recovery.complete(profile.email, code, newPassword);
        setCodeSent(false);
        setCode("");
        setNewPassword("");
        setConfirmation("");
        await signOut();
      }
    } catch (error) {
      setPasswordError(
        error instanceof AuthenticationError ? error.message : userError(error, "Could not complete this request. Please try again."),
      );
    } finally {
      setBusy(false);
    }
  }
  const confirmDelete = (token: string) => {
    if (Platform.OS === "web") {
      if (
        globalThis.confirm(
          "Permanently delete your account and saved cycle data? This cannot be undone.",
        )
      )
        void deleteAccount(token);
      return;
    }
    Alert.alert(
      "Delete your account permanently?",
      "This permanently deletes your Crimson Rhythm account and its saved cycle data. This cannot be undone. Internet is required.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete account",
          style: "destructive",
          onPress: () => {
            void deleteAccount(token);
          },
        },
      ],
    );
  };
  function beginDeletion() {
    if (!session || !base) {
      setMessage("Connect to the internet to delete your account.");
      return;
    }
    if (!hasRecentAuthentication(session.idToken)) {
      setShowReauthentication(true);
      return;
    }
    confirmDelete(session.idToken);
  }

  async function reauthenticateForDeletion(method: "password" | "Google" | "SignInWithApple") {
    setBusy(true);
    setMessage("");
    try {
      const token = await reauthenticate(method, reauthPassword);
      if (token) {
        setShowReauthentication(false);
        setReauthPassword("");
        confirmDelete(token);
      }
    } catch (error) {
      setMessage(error instanceof AuthenticationError ? error.message : userError(error, "Could not verify your sign-in. Please try again."));
    } finally {
      setBusy(false);
    }
  }

  async function deleteAccount(token: string) {
    setBusy(true);
    setMessage("");
    try {
      const result = await apiDelete<{ deleted: boolean; pending?: boolean }>("/users/me", { token });
      if (!result.deleted && !result.pending) throw new Error("Account deletion was not confirmed.");
      // A durable pending deletion already disables account access.
      if (profile?.sub) {
        const sub = profile.sub;
        await removeAccountStore(sub).catch(() => {});
        await AsyncStorage.removeItem("crimson.support-draft." + sub).catch(
          () => {},
        );
        await AsyncStorage.multiRemove([
          `crimson-rhythm:cycle-data:v1:${sub}`,
          `crimson-rhythm:cycle-onboarding:v1:${sub}`,
          `crimson-rhythm:cycle-onboarding:v1:${sub}:pending`,
          `crimson-rhythm:sync:v1:${sub}`,
          `crimson-rhythm:theme:v1:${sub}`,
        ]).catch(() => {});
        if (Platform.OS !== "web")
          await SecureStore.deleteItemAsync(`crimson.pin.${sub}`).catch(
            () => {},
          );
      }
      await signOut().catch(() => {});
      if (result.pending && Platform.OS !== "web") Alert.alert("Deletion requested", "Your account is disabled and deletion is still processing.");
      router.replace("/welcome");
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        setShowReauthentication(true);
        setMessage("Verify your sign-in to continue deleting this account.");
      } else {
        setMessage(userError(error, "Could not confirm deletion. Try again or contact support."));
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <View
      style={{
        gap: 16,
        flexGrow: 1,
        width: "100%",
        maxWidth: 740,
        alignSelf: "center",
      }}
    >
      {section === "account" && (
        <View style={{ width: "100%", gap: theme.spacing.md }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Pressable
              accessibilityRole="button"
              disabled={busy || !store}
              accessibilityLabel="Choose account avatar"
              onPress={() => setChooser(!chooser)}
              style={{
                width: 52,
                height: 52,
                borderRadius: theme.radius.pill,
                backgroundColor: theme.colors.roseWash,
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <Text style={{ fontSize: 27, color: theme.colors.rose }}>
                {avatarChoices.find((a) => a.id === avatar)?.icon}
              </Text>
            </Pressable>
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={{ color: theme.colors.muted, fontSize: 12 }}>
                Signed in as
              </Text>
              <Text numberOfLines={2} style={{ color: theme.colors.text }}>
                {profile?.email ?? "My account"}
              </Text>
            </View>
          </View>
          {chooser && (
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                gap: 10,
                padding: 12,
                backgroundColor: theme.colors.surface,
                borderRadius: theme.radius.md,
              }}
            >
              {avatarChoices.map((choice) => (
                <Pressable
                  key={choice.id}
                  accessibilityRole="button"
                  disabled={busy || !store}
                  accessibilityLabel={`Choose ${choice.id} avatar`}
                  onPress={() => {
                    void saveAvatar(choice.id);
                  }}
                  style={{
                    width: 52,
                    height: 52,
                    alignItems: "center",
                    justifyContent: "center",
                    borderRadius: theme.radius.pill,
                    backgroundColor:
                      avatar === choice.id
                        ? theme.colors.roseWash
                        : theme.colors.background,
                  }}
                >
                  <Text style={{ fontSize: 26, color: theme.colors.rose }}>
                    {choice.icon}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() => onNavigate("privacy")}
            style={[g.choiceRow, { minHeight: 52 }]}
          >
            <Text style={[g.body, { flex: 1 }]}>♧ Privacy &amp; Data</Text>
            <Text style={g.body}>›</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => onNavigate("terms")} style={[g.choiceRow, { minHeight: 52 }]}>
            <Text style={[g.body, { flex: 1 }]}>Terms and Conditions</Text>
            <Text style={g.body}>›</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => onNavigate("account-options")}
            style={[g.choiceRow, { minHeight: 52 }]}
          >
            <Text style={[g.body, { flex: 1 }]}>⚙ Account options</Text>
            <Text style={g.body}>›</Text>
          </Pressable>
        </View>
      )}
      {section === "account-options" && (
        <>
          <ActionButton onPress={() => onNavigate("password")}>
            Change password ›
          </ActionButton>
          <ActionButton
            variant="danger"
            onPress={() => onNavigate("delete-account")}
          >
            Delete account ›
          </ActionButton>
        </>
      )}
      {section === "password" && (
        <View style={{ gap: 12 }}>
          <Text style={{ color: theme.colors.muted }}>
            Password recovery for email sign-in. Google and Apple passwords are
            managed by those providers.
          </Text>
          {!!passwordError && <AuthErrorNotice>{passwordError}</AuthErrorNotice>}
          {codeSent && (
            <>
              <AuthField
                label="Verification code"
                value={code}
                onChange={setCode}
                code
                disabled={busy}
              />
              <AuthField
                label="New password"
                value={newPassword}
                onChange={setNewPassword}
                password
                disabled={busy}
              />
              <AuthField
                label="Confirm password"
                value={confirmation}
                onChange={setConfirmation}
                password
                disabled={busy}
              />
              <Text style={{ color: theme.colors.muted }}>
                {passwordRequirements}
              </Text>
            </>
          )}
          <ActionButton
            variant="primary"
            disabled={busy}
            onPress={() => {
              void passwordAction();
            }}
          >
            {codeSent ? "Confirm new password" : "Send reset code"}
          </ActionButton>
        </View>
      )}
      {section === "delete-account" && (
        <View style={{ gap: 16 }}>
          <Text style={{ color: theme.colors.text }}>
            Permanently delete your account and saved cycle data. This cannot be
            undone. You may be asked to verify your sign-in. Deleting your account does not cancel a store subscription;
            cancel it in Subscription / Billing first.
          </Text>
          <ActionButton
            variant="danger"
            disabled={busy}
            onPress={beginDeletion}
          >
            Delete account
          </ActionButton>
          {showReauthentication && (
            <View style={{ gap: 8 }}>
              <Text style={{ color: theme.colors.text }}>Verify your sign-in to continue.</Text>
              {profile?.email && (
                <>
                  <AuthField label="Password" value={reauthPassword} onChange={setReauthPassword} password disabled={busy} />
                  <ActionButton disabled={busy || !reauthPassword} onPress={() => void reauthenticateForDeletion("password")}>
                    Verify password
                  </ActionButton>
                </>
              )}
              <ActionButton disabled={busy} onPress={() => void reauthenticateForDeletion("Google")}>Verify with Google</ActionButton>
              <ActionButton disabled={busy} onPress={() => void reauthenticateForDeletion("SignInWithApple")}>Verify with Apple</ActionButton>
              <ActionButton disabled={busy} onPress={() => { setShowReauthentication(false); setReauthPassword(""); }}>
                Cancel
              </ActionButton>
            </View>
          )}
        </View>
      )}
      {busy && <ActivityIndicator color={theme.colors.primary} />}
      {!!message && (
        <Text
          accessibilityLiveRegion="polite"
          style={{ color: theme.colors.text }}
        >
          {message}
        </Text>
      )}
    </View>
  );
}
