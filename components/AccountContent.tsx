import { userError } from "@/src/services/diagnostics";
import { apiDelete, apiPost, ApiError } from "@/src/services/api";
import { hasRecentAuthentication, setSignedOutNotice } from "@/src/services/auth";
import { useSync, visible } from "@/src/providers/SyncProvider";
import { removeAccountStore } from "@/src/services/sync/engine";
import { ActionButton } from "@/components/ActionButton";
import { StoreBillingActions } from "./StoreBillingActions";
import { useSubscription } from "@/src/providers/SubscriptionProvider";
import { useAppTheme } from "@/components/ThemeProvider";
import { useAuth } from "@/src/providers/AuthProvider";
import { AuthenticationError } from "@/src/services/cognito";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { router } from "expo-router";
import * as SecureStore from "expo-secure-store";
import { useEffect, useRef, useState } from "react";
import { usePanelNavigationGuard } from "./PanelNavigationGuard";
import {
  ActivityIndicator,
  Alert,
  Platform,
  Pressable,
  Text,
  View,
} from "react-native";
import { getPasswordSignInMethods } from "@/src/services/passwordRecovery";
import { AuthField } from "./AuthFields";
import { AccountPasswordReset } from "./PasswordReset";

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
  allowProfileEdits = true,
  onNavigate,
}: {
  allowProfileEdits?: boolean;
  section?: "account" | "account-options" | "password" | "delete-account";
  onNavigate: (
    panel: "privacy" | "terms" | "account-options" | "password" | "delete-account",
  ) => void;
}) {
  const { profile, session, reauthenticate, signOut, savePreferredName } = useAuth();
  const { theme, styles: g } = useAppTheme();
  const { access } = useSubscription();
  const [showReauthentication, setShowReauthentication] = useState(false);
  const [verificationCode, setVerificationCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  const [methods, setMethods] = useState<Awaited<ReturnType<typeof getPasswordSignInMethods>>["methods"]>([]);
  const [editingName, setEditingName] = useState<string>();
  const savingName = useRef(false);
  const [chooser, setChooser] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [panelState, setPanelState] = useState({ section, passwordVisited: section === "password" });
  const passwordVisited = panelState.passwordVisited || section === "password";
  if (panelState.section !== section) {
    setPanelState({ section, passwordVisited });
    if (section !== "delete-account") {
      setShowReauthentication(false);
      setVerificationCode("");
      setCodeSent(false);
      setMethods([]);
      setMessage("");
    }
  }
  const deletion = useRef<"idle" | "verifying" | "confirming" | "deleting">("idle");
  const active = useRef(false);
  const navigationGuard = usePanelNavigationGuard();
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useEffect(() => {
    if (section !== "delete-account") deletion.current = "idle";
  }, [section]);
  const base = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "");
  const { store, write } = useSync();
  const avatar = (store ? visible(store, "avatar")?.id : "flower") ?? "flower";
  const finishName = () => {
    if (savingName.current || editingName === undefined) return;
    const name = editingName.trim();
    if (name === (profile?.preferredName ?? "")) {
      setEditingName(undefined);
      return;
    }
    savingName.current = true;
    setMessage("");
    setBusy(true);
    void savePreferredName(name).then(() => setEditingName(undefined))
      .catch(() => setMessage("Couldn’t save your name. Edit the field and try again."))
      .finally(() => { savingName.current = false; setBusy(false); });
  };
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
  const confirmDelete = (token: string, grant?: string) => {
    if (!active.current) return;
    deletion.current = "confirming";
    const cancel = () => {
      if (deletion.current === "confirming") deletion.current = "idle";
    };
    const confirm = () => {
      if (!active.current || deletion.current !== "confirming") return;
      deletion.current = "deleting";
      void deleteAccount(token, grant);
    };
    if (Platform.OS === "web") {
      if (
        globalThis.confirm(
          "Permanently delete your account and saved cycle data? This cannot be undone. Apple renewals must be canceled with Apple; check your store before deleting.",
        )
      )
        confirm();
      else cancel();
      return;
    }
    Alert.alert(
      "Delete your account permanently?",
      "This permanently deletes your account and saved data. Apple renewals must be canceled with Apple. This cannot be undone.",
      [
        { text: "Cancel", style: "cancel", onPress: cancel },
        {
          text: "Delete account",
          style: "destructive",
          onPress: confirm,
        },
      ],
      { cancelable: true, onDismiss: cancel },
    );
  };
  function beginDeletion() {
    if (deletion.current !== "idle") return;
    if (!session || !base) {
      setMessage("Connect to the internet to delete your account.");
      return;
    }
    if (!hasRecentAuthentication(session.idToken)) {
      void loadDeletionMethods(session.idToken);
      return;
    }
    confirmDelete(session.idToken);
  }

  async function verifyDeletion(work: () => Promise<void>, failure: string) {
    if (deletion.current !== "idle") return;
    deletion.current = "verifying";
    const releaseNavigation = navigationGuard(() => {});
    setBusy(true);
    setMessage("");
    try {
      await work();
    } catch (error) {
      if (!active.current) return;
      if (error instanceof ApiError && error.status === 429 && error.retryAfterSeconds) {
        setMessage(`Please wait ${error.retryAfterSeconds} seconds before requesting another code.`);
      } else {
        setMessage(failure);
      }
    } finally {
      if (deletion.current === "verifying") deletion.current = "idle";
      releaseNavigation();
      if (active.current) setBusy(false);
    }
  }

  async function requestDeletionCode(token: string) {
    await apiPost("/users/me/deletion-verification/start", {}, { token, timeoutMs: 18000 });
    if (active.current) {
      setVerificationCode("");
      setCodeSent(true);
    }
  }

  function loadDeletionMethods(token: string) {
    return verifyDeletion(async () => {
      const { methods: linked } = await getPasswordSignInMethods(token);
      if (!linked.length) throw new Error("No linked sign-in methods");
      if (!active.current) return;
      setMethods(linked);
      setShowReauthentication(true);
      if (linked.length === 1 && linked[0] === "native") {
        try { await requestDeletionCode(token); }
        catch (error) {
          if (error instanceof ApiError && error.status === 429) throw error;
          if (active.current) setMessage("Couldn’t send a verification code. Please try again.");
        }
      }
    }, "Couldn’t check how you sign in. Please try again.");
  }

  function reauthenticateForDeletion(method: "Google" | "SignInWithApple") {
    return verifyDeletion(async () => {
      const token = await reauthenticate(method);
      if (!token) throw new Error("Verification interrupted");
      if (active.current && deletion.current === "verifying") confirmDelete(token);
    }, "Couldn’t verify your sign-in. Please try again.");
  }

  function verifyDeletionCode(token: string) {
    return verifyDeletion(async () => {
      const { grant } = await apiPost<{ grant: string }>("/users/me/deletion-verification/verify",
        { code: verificationCode.trim() }, { token });
      if (!grant) throw new Error("Verification incomplete");
      if (active.current && deletion.current === "verifying") {
        setVerificationCode("");
        setCodeSent(false);
        confirmDelete(token, grant);
      }
    }, "That code is incorrect, expired, or already used. Please try again.");
  }

  async function deleteAccount(token: string, grant?: string) {
    const releaseNavigation = navigationGuard(() => {});
    setDeleting(true);
    setMessage("");
    try {
      const result = await apiDelete<{ deleted: boolean; pending?: boolean; appleDisconnectRequired?: boolean; billingCleanupQueued?: boolean }>("/users/me", { token, body: grant ? { grant } : undefined });
      if (!result.deleted && !result.pending) throw new Error("Account deletion was not confirmed.");
      // A durable pending deletion already disables account access.
      if (profile?.sub) {
        const sub = profile.sub;
        await Promise.allSettled([removeAccountStore(sub), AsyncStorage.removeItem("crimson.journal-migrated." + sub)]);
        await AsyncStorage.removeItem("crimson.support-draft." + sub).catch(
          () => {},
        );
        await AsyncStorage.multiRemove([
          `crimson-rhythm:cycle-data:v1:${sub}`,
          `crimson-rhythm:cycle-onboarding:v1:${sub}`,
          `crimson-rhythm:cycle-onboarding:v1:${sub}:pending`,
          `crimson-rhythm:sync:v1:${sub}`,
          `crimson-rhythm:theme:v1:${sub}`,
          `crimson:calendar-view:${sub}`,
        ]).catch(() => {});
        if (Platform.OS !== "web")
          await SecureStore.deleteItemAsync(`crimson.pin.${sub}`).catch(
            () => {},
          );
      }
      if (active.current) {
        const notice = [result.pending ? "Your account is disabled and deletion is still processing." : "Your Crimson Rhythm account was deleted."];
        if (result.billingCleanupQueued && (access?.billingStore === "play_store" || access?.offlineMode || !access)) notice.push("Google Play renewal cancellation was queued; check Google Play to confirm.");
        if (access?.billingStore === "app_store" || access?.offlineMode || !access) notice.push("If you subscribed through Apple, cancel renewal in your Apple Account settings.");
        if (result.appleDisconnectRequired) notice.push("To disconnect Crimson Rhythm from Apple, go to Settings → your name → Sign in with Apple on iPhone, or account.apple.com → Sign-In & Security → Sign in with Apple on the web. Choose Crimson Rhythm and stop using Sign in with Apple.");
        setSignedOutNotice(notice.join(" "));
        await signOut().catch(() => {});
        router.replace("/welcome");
      }
    } catch (error) {
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        setShowReauthentication(false);
        setCodeSent(false);
        setVerificationCode("");
        setMessage("Verification expired. Tap Delete account to verify again.");
      } else {
        setMessage(userError(error, "Could not confirm deletion. Try again or contact support."));
      }
    } finally {
      releaseNavigation();
      deletion.current = "idle";
      setDeleting(false);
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
            {allowProfileEdits && <Pressable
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
            </Pressable>}
            <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
              <Text style={{ color: theme.colors.muted, fontSize: 12 }}>
                Signed in as
              </Text>
              <Text numberOfLines={2} style={{ color: theme.colors.text }}>
                {profile?.email ?? "My account"}
              </Text>
            </View>
          </View>
          {allowProfileEdits && <AuthField name label="Preferred name"
            value={editingName ?? profile?.preferredName ?? ""}
            onFocus={() => setEditingName(value => value ?? profile?.preferredName ?? "")}
            onChange={setEditingName} onBlur={finishName} onSubmit={finishName} disabled={busy} />}
          {allowProfileEdits && chooser && (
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
            <Text style={[g.body, { flex: 1 }]}>Privacy &amp; Data</Text>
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
        <View style={{ marginTop: theme.spacing.sm, gap: theme.spacing.sm }}>
          <ActionButton onPress={() => onNavigate("password")}>
            Change password ›
          </ActionButton>
          <ActionButton
            variant="danger"
            onPress={() => onNavigate("delete-account")}
          >
            Delete account ›
          </ActionButton>
        </View>
      )}
      {passwordVisited && session && (
        <View style={section === "password" ? { marginTop: theme.spacing.sm } : { display: "none" }}>
          <AccountPasswordReset email={profile?.email ?? ""} token={session.idToken} visible={section === "password"} onComplete={signOut} />
        </View>
      )}
      {section === "delete-account" && (
        <View style={{ gap: 16, marginTop: theme.spacing.sm }}>
          <Text style={{ color: theme.colors.text }}>
            Permanently delete your account and saved cycle data. This cannot be
            undone. You may be asked to verify your sign-in. Minimal keyed anti-abuse records may be retained separately from your account and health data.
          </Text>
          {!access?.previewPlan && (access?.subscriptionActive || access?.billingStore || access?.offlineMode || !access) &&
            <StoreBillingActions access={access} deletion disabled={busy || deleting} />}
          {(!showReauthentication || deleting) && <ActionButton
            variant="danger"
            disabled={busy || deleting}
            onPress={beginDeletion}
          >
            {deleting ? "Deleting account…" : "Delete account"}
          </ActionButton>}
          {deleting && <Text accessibilityLiveRegion="polite" style={g.caption}>Deleting your account and saved records…</Text>}
          {showReauthentication && !deleting && (
            <View style={{ gap: 8 }}>
              <Text style={{ color: theme.colors.text }}>Verify your sign-in to continue.</Text>
              {methods.includes("native") && session && (
                <>
                  {codeSent && <AuthField label="Verification code" value={verificationCode}
                    onChange={setVerificationCode} code disabled={busy}
                    onSubmit={() => { if (/^\d{8}$/.test(verificationCode.trim())) void verifyDeletionCode(session.idToken); }} />}
                  {codeSent && <ActionButton disabled={busy || !/^\d{8}$/.test(verificationCode.trim())}
                    onPress={() => void verifyDeletionCode(session.idToken)}>Verify code</ActionButton>}
                  <ActionButton disabled={busy} onPress={() => void verifyDeletion(
                    () => requestDeletionCode(session.idToken), "Couldn’t send a verification code. Please try again.",
                  )}>{codeSent ? "Resend verification code" : "Send verification code"}</ActionButton>
                </>
              )}
              {methods.includes("google") && <ActionButton disabled={busy} onPress={() => void reauthenticateForDeletion("Google")}>Verify with Google</ActionButton>}
              {methods.includes("apple") && <ActionButton disabled={busy} onPress={() => void reauthenticateForDeletion("SignInWithApple")}>Verify with Apple</ActionButton>}
              <ActionButton disabled={busy} onPress={() => { setShowReauthentication(false); setCodeSent(false); setVerificationCode(""); }}>
                Cancel
              </ActionButton>
            </View>
          )}
        </View>
      )}
      {busy && <ActivityIndicator color={theme.colors.primaryAction} />}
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
