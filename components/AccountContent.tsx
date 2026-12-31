import { userError } from "@/src/services/diagnostics";
import { apiDelete, apiPost, ApiError } from "@/src/services/api";
import { setSignedOutNotice } from "@/src/services/auth";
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
  Linking,
  Platform,
  Pressable,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { AuthField } from "./AuthFields";
import { AccountPasswordReset } from "./PasswordReset";

export function AccountDeletionDetails() {
  const { styles: g } = useAppTheme();
  return <View style={{ gap: 12 }}>
    <Text style={g.body}>
        Deletion removes your account, cycle and journal records, and database
        support messages. A keyed identifier and original free-access deadline
        remain for repeat-trial prevention. Delivered support email and backups
        require separate processing. A minimal keyed refund-abuse restriction may also be retained.
        Google Play renewal cancellation is requested automatically during in-app deletion;
        Apple subscriptions must be canceled through Apple. Store refund requests remain separate.
      </Text>
      <Text style={g.body}>
        If you used Sign in with Apple, you can also disconnect Crimson Rhythm
        in your Apple Account settings after submitting the deletion request.
      </Text>
      <ActionButton variant="quiet" onPress={() => {
        void Linking.openURL("https://support.apple.com/en-us/102571");
      }}>
        Apple instructions for disconnecting
      </ActionButton>
  </View>;
}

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
  const { profile, session, signOut, savePreferredName } = useAuth();
  const { theme, styles: g } = useAppTheme();
  const { access } = useSubscription();
  const { width, fontScale } = useWindowDimensions();
  const titleContentGap = Math.min(theme.spacing.lg, Math.max(theme.spacing.md, Math.min(width, 740) * 0.045 * Math.max(1, fontScale)));
  const [acknowledged, setAcknowledged] = useState(false);
  const [deletionGrant, setDeletionGrant] = useState<string>();
  const [verificationCode, setVerificationCode] = useState("");
  const [codeSent, setCodeSent] = useState(false);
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
      setAcknowledged(false);
      setDeletionGrant(undefined);
      setVerificationCode("");
      setCodeSent(false);
      setMessage("");
    }
  }
  const deletion = useRef<"idle" | "verifying" | "deleting">("idle");
  const active = useRef(false);
  const navigationGuard = usePanelNavigationGuard();
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useEffect(() => {
    if (section !== "delete-account") deletion.current = "idle";
  }, [section]);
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

  function verifyDeletionCode(token: string) {
    return verifyDeletion(async () => {
      const { grant } = await apiPost<{ grant: string }>("/users/me/deletion-verification/verify",
        { code: verificationCode.trim() }, { token });
      if (!grant) throw new Error("Verification incomplete");
      if (active.current && deletion.current === "verifying") {
        setVerificationCode("");
        setCodeSent(false);
        setDeletionGrant(grant);
      }
    }, "That code is incorrect, expired, or already used. Please try again.");
  }

  async function deleteAccount(token: string, grant: string) {
    if (!acknowledged || deletion.current !== "idle") return;
    deletion.current = "deleting";
    const releaseNavigation = navigationGuard(() => {});
    setDeleting(true);
    setMessage("");
    try {
      const result = await apiDelete<{ deleted: boolean; pending?: boolean; appleDisconnectRequired?: boolean; billingCleanupQueued?: boolean }>("/users/me", { token, body: { grant } });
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
        setDeletionGrant(undefined);
        setCodeSent(false);
        setVerificationCode("");
        setMessage("Verification expired. Request a new code.");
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
        <View style={{ marginTop: titleContentGap, gap: theme.spacing.sm }}>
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
        <View style={section === "password" ? { marginTop: titleContentGap } : { display: "none" }}>
          <AccountPasswordReset email={profile?.email ?? ""} token={session.idToken} visible={section === "password"} onComplete={signOut} />
        </View>
      )}
      {section === "delete-account" && (
        <View style={{ gap: 16, marginTop: titleContentGap }}>
          <Text style={{ color: theme.colors.text }}>
            Permanently delete your account and saved cycle data. This cannot be
            undone. Verify your email before deleting. Minimal keyed anti-abuse records may be retained separately from your account and health data.
          </Text>
          {!access?.previewPlan && (access?.subscriptionActive || access?.billingStore || access?.offlineMode || !access) &&
            <StoreBillingActions access={access} deletion disabled={busy || deleting} />}
          <AccountDeletionDetails />
          <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: acknowledged }}
            disabled={busy || deleting} onPress={() => setAcknowledged(value => !value)}
            style={{ minHeight: 44, justifyContent: "center" }}>
            <Text style={{ color: theme.colors.text }}>
              {acknowledged ? "☑" : "☐"} I understand that deleting my account is permanent.
            </Text>
          </Pressable>
          {session && !deletionGrant && (
            <>
              {codeSent && <AuthField label="Verification code" value={verificationCode}
                onChange={setVerificationCode} code disabled={busy || !acknowledged}
                onSubmit={() => {
                  if (acknowledged && /^\d{8}$/.test(verificationCode.trim()))
                    void verifyDeletionCode(session.idToken);
                }} />}
              {codeSent ? (
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                  <Pressable accessibilityRole="button" disabled={busy || !acknowledged}
                    style={[g.textAction, { flexShrink: 1 }]}
                    onPress={() => void verifyDeletion(() => requestDeletionCode(session.idToken), "Couldn’t send a verification code. Please try again.")}>
                    <Text style={[g.linkText, (busy || !acknowledged) && { opacity: theme.opacity.disabled }]}>Resend verification code</Text>
                  </Pressable>
                  <ActionButton disabled={busy || !acknowledged || !/^\d{8}$/.test(verificationCode.trim())}
                    onPress={() => void verifyDeletionCode(session.idToken)} style={{ marginLeft: "auto" }}>Verify code</ActionButton>
                </View>
              ) : <ActionButton disabled={busy || !acknowledged} onPress={() => void verifyDeletion(
                () => requestDeletionCode(session.idToken), "Couldn’t send a verification code. Please try again.",
              )} style={{ alignSelf: "flex-end" }}>Send verification code</ActionButton>}
            </>
          )}
          {session && deletionGrant && acknowledged && (
            <ActionButton variant="danger" style={{ alignSelf: "flex-end" }} disabled={busy || deleting}
              onPress={() => void deleteAccount(session.idToken, deletionGrant)}>
              {deleting ? "Deleting account…" : "Confirm delete account"}
            </ActionButton>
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
