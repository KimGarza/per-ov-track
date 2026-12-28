import { HistoryModal } from "./HistoryModal";
import { DevAccountReset } from "./DevAccountReset";
import { useDevShortcut } from "@/hooks/useDevShortcut";
import { createRecoveryAttempt, requestRecoveryCode } from "@/src/services/passwordRecovery";
import { userError } from "@/src/services/diagnostics";
import { LegalViewer } from "./LegalPage";
import { HealthPrivacyLink } from "./PrivacyNotices";
import { prelaunchTerms, usePublishedTerms } from "@/src/services/publishedTerms";
import { useAuth } from "@/src/providers/AuthProvider";
import {
  AuthenticationError,
  confirmEmailAccount,
  createEmailAccount,
  resendEmailCode,
} from "@/src/services/cognito";
import {
  normalizeEmail,
  passwordResetResendDelayMs,
  missingPasswordRules,
  validEmail,
  validPassword,
} from "@/utils/authValidation";
import { ApiError } from "@/src/services/api";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { useRef, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AuthButton } from "./AuthButton";
import { AuthErrorNotice, AuthField } from "./AuthFields";
import { PasswordReset, resetUnavailableMessage } from "./PasswordReset";

import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

export { AuthErrorNotice, AuthField } from "./AuthFields";

type Mode = "signin" | "signup" | "verify" | "forgot" | "reset";
// Cognito signup sessions are short-lived and stay in memory across auth screens.
const pendingConfirmations = new Map<string, { session: string; expiresAt: number }>();
const titles = {
  signin: "Hello lovely <3",
  signup: "Create your account",
  verify: "Verify your email",
  forgot: "Forgot your password?",
  reset: "Choose a new password",
};
export function AuthForm({ mode }: { mode: Mode }) {
  const { session, signIn, signInWithEmail, signInVerifiedEmail } = useAuth();
  const social = mode === "signin" || mode === "signup";
  const resetShortcut = useDevShortcut(social && !session);
  const { styles: g, theme } = useAppTheme();
  const params = useLocalSearchParams<{ email?: string; notice?: string; request?: string; purpose?: string; resendAfter?: string }>();
  const inFlight = useRef(false);
  const [recovery] = useState(createRecoveryAttempt);
  const [email, setEmail] = useState(
    typeof params.email === "string" ? params.email : "",
  );
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [verificationRequested, setVerificationRequested] = useState(params.request !== "1");
  const [nextCodeRequest, setNextCodeRequest] = useState(0);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [existingAccountEmail, setExistingAccountEmail] = useState("");
  const { document, error: termsUnavailable, retry: reloadTerms } = usePublishedTerms(mode === "signup");
  const signupTerms = document ?? prelaunchTerms;
  const [agreedVersion, setAgreedVersion] = useState<string>();
  const agreed = !!document && agreedVersion === document.version;
  const [signupCodePending, setSignupCodePending] = useState(false);
  const [legal, setLegal] = useState<"terms" | "privacy" | null>(null);
  if (session) return <Redirect href="/" />;
  if (mode === "reset" && !validEmail(normalizeEmail(email))) return <Redirect href="/forgot-password" />;
  const emailError =
    submitted && !validEmail(normalizeEmail(email))
      ? "Enter a valid email address."
      : undefined;
  const choosingPassword = mode === "signup";
  const needsPassword = mode === "signin" || choosingPassword;
  const needsCode = (mode === "verify" && verificationRequested) || signupCodePending;
  const passwordIssues = choosingPassword ? missingPasswordRules(password) : [];
  const passwordError = submitted ? (
    mode === "signin" && !password ? "Enter your password."
      : passwordIssues.length ? "Complete the password requirements below." : undefined
  ) : undefined;
  const confirmError = submitted && choosingPassword && (!confirm || confirm !== password)
    ? confirm ? "Passwords must match." : "Confirm your password." : undefined;
  const validCode = (signupCodePending ? /^\d{8}$/ : /^\d{6}$/).test(code.trim());
  const codeError = submitted && needsCode && !validCode ? "Enter the code from your email." : undefined;
  async function run(work: () => Promise<unknown>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setExistingAccountEmail("");
    setMessage("");
    try {
      await work();
    } catch (e) {
      if (e instanceof AuthenticationError && mode === "signin" && e.code === "PasswordResetRequiredException") {
        router.push({ pathname: "/forgot-password", params: { email: normalizeEmail(email) } });
      } else if (e instanceof AuthenticationError && mode === "signin" && e.code === "UserNotConfirmedException") {
        router.push({ pathname: "/verify-email", params: { email: normalizeEmail(email), request: "1" } });
      } else if (e instanceof AuthenticationError && mode === "signin" &&
          ["NotAuthorizedException", "UserNotFoundException"].includes(e.code)) {
        setError("Email or password is incorrect.");
      } else if (e instanceof ApiError && e.status === 429) {
        setError("Too many requests. Please wait before trying again.");
      } else {
        setError(e instanceof AuthenticationError ? e.message : userError(e, "Could not complete this request. Please try again."));
      }
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  function requestCode(work: () => Promise<void>) {
    if (Date.now() < nextCodeRequest) {
      setError("Wait a minute before requesting another code.");
      return;
    }
    void run(async () => {
      await work();
      setNextCodeRequest(Date.now() + 60_000);
    });
  }

  function requestVerification() {
    requestCode(async () => {
      try {
        await resendEmailCode(email);
        pendingConfirmations.delete(normalizeEmail(email));
      } catch (error) {
        if (!(error instanceof AuthenticationError) ||
            !["UserNotFoundException", "NotAuthorizedException", "InvalidParameterException"].includes(error.code)) throw error;
      }
      setVerificationRequested(true);
      setSubmitted(false);
      setMessage("If verification is pending for this email, we’ll send a code.");
    });
  }

  function submit() {
    setSubmitted(true);
    setError("");
    setExistingAccountEmail("");
    if (
      (mode === "signup" && !agreed) ||
      !validEmail(normalizeEmail(email)) ||
      (mode === "signin" && !password) ||
      (choosingPassword && (!validPassword(password) || !confirm || confirm !== password)) ||
      (needsCode && !validCode)
    ) return;
    if (mode === "verify" && !verificationRequested) {
      requestVerification();
      return;
    }
    void run(async () => {
      const address = normalizeEmail(email);
      if (mode === "signup") {
        if (signupCodePending) {
          await recovery.complete(address, code, password, "signup");
          try {
            await signInWithEmail(address, password, agreed ? signupTerms.version : false);
          } catch {
            if (agreed) await AsyncStorage.setItem(`crimson:terms-pending:${address}`, signupTerms.version).catch(() => {});
            setSignupCodePending(false);
            setCode("");
            setPassword("");
            setConfirm("");
            router.replace({
              pathname: "/sign-in",
              params: { email: address, notice: "Password saved. Sign in with your new password." },
            });
          }
          return;
        }
        const signup = await createEmailAccount(address, password).catch(async (error) => {
          if (error instanceof AuthenticationError &&
              error.code === "UsernameExistsException") {
            const result = await requestRecoveryCode(address, "signup");
            if (result.requested) {
              setSignupCodePending(true);
              setSubmitted(false);
              setMessage("Check your email for your verification code.");
            } else {
              setExistingAccountEmail(address);
            }
            return null;
          }
          throw error;
        });
        if (!signup) return;
        const { Session } = signup;
        if (Session) {
          const now = Date.now();
          for (const [key, pending] of pendingConfirmations)
            if (pending.expiresAt <= now) pendingConfirmations.delete(key);
          pendingConfirmations.set(address, { session: Session, expiresAt: now + 180_000 });
        }
        await AsyncStorage.setItem(`crimson:terms-pending:${address}`, signupTerms.version).catch(() => {});
        setPassword("");
        setConfirm("");
        router.push({ pathname: "/verify-email", params: { email: address } });
      }
      if (mode === "signin") {
        const pendingSignup = (await AsyncStorage.getItem(`crimson:terms-pending:${address}`).catch(() => null));
        await signInWithEmail(address, password, pendingSignup === "yes" ? true : pendingSignup ?? false);
        if (pendingSignup) await AsyncStorage.removeItem(`crimson:terms-pending:${address}`).catch(() => {});
      }
      if (mode === "verify") {
        const pending = pendingConfirmations.get(address);
        const signupSession = pending && pending.expiresAt > Date.now() ? pending.session : undefined;
        const confirmation = await confirmEmailAccount(address, code, signupSession).catch((error) => {
          if (signupSession && error instanceof AuthenticationError &&
              ["NotAuthorizedException", "InvalidParameterException"].includes(error.code)) {
            return confirmEmailAccount(address, code);
          }
          throw error;
        });
        const { Session } = confirmation;
        pendingConfirmations.delete(address);
        if (Session) {
          try {
            const terms = (await AsyncStorage.getItem(`crimson:terms-pending:${address}`).catch(() => null));
            await signInVerifiedEmail(address, Session, terms === "yes" ? true : terms ?? false);
            if (terms) await AsyncStorage.removeItem(`crimson:terms-pending:${address}`).catch(() => {});
            return;
          } catch {
            // Confirmation succeeded. A returning sign-in can still initialize the account.
          }
        }
        router.replace({
          pathname: "/sign-in",
          params: { email: address, notice: "Email verified. You can now sign in." },
        });
      }
      if (mode === "forgot") {
        const { requested } = await requestRecoveryCode(address);
        if (!requested) {
          setError(resetUnavailableMessage);
          return;
        }
        router.push({ pathname: "/reset-password", params: {
          email: address, resendAfter: String(Date.now() + passwordResetResendDelayMs),
        } });
      }
    });
  }
  const validationNotice = [
    emailError, passwordError, confirmError, codeError,
    mode === "signup" && submitted && !agreed ? "Agree above before creating an account." : undefined,
  ].filter(Boolean).join(" ");
  if (googleLoading) return <SafeAreaView style={[g.screen, { justifyContent: "center", backgroundColor: theme.colors.background }]}>
    <ActivityIndicator color={theme.colors.primaryAction} accessibilityLabel="Signing in with Google" />
  </SafeAreaView>;
  return (
    <SafeAreaView style={g.screen} {...resetShortcut.tapProps}>
      {legal && <HistoryModal visible animationType="none" onRequestClose={() => setLegal(null)}>
        <LegalViewer terms={legal === "terms"} document={legal === "terms" ? document ?? undefined : undefined}
          onBack={() => setLegal(null)} />
      </HistoryModal>}

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          {...resetShortcut.tapProps}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={g.authPage}
        >
          <View style={g.authContainer} {...resetShortcut.tapProps}>
            {mode !== "signin" && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back to sign in"
              disabled={busy}
              onPress={() => router.replace("/sign-in")}
              style={g.textAction}
            >
              <Text style={g.body}>‹ Back</Text>
            </Pressable>
            )}
            <View style={[g.card, g.authCard]}>
              <Text style={[g.sectionHeading, { textAlign: "center" }]}>
                Crimson Rhythm
              </Text>
              <Text
                accessibilityRole="header"
                style={[g.heading, { textAlign: "center", fontSize: 32 }]}
              >
                {mode === "reset" ? "Reset your password" : titles[mode]}
              </Text>
              <Text style={[g.caption, { textAlign: "center" }]}>
                {mode === "signup"
                  ? "A little space to care for you."
                  : mode === "verify"
                    ? verificationRequested ? "Check your email for your confirmation code." : "Enter the email you used to sign up."
                    : mode === "forgot"
                      ? "Enter your email to request a password reset."
                      : mode === "reset"
                        ? ""
                        : "Choose how you want to sign-in."}
              </Text>
              {mode === "signin" && (
                <AuthButton label="New here? Get started" disabled={busy} onPress={() => router.push("/sign-up")} />
              )}
              {existingAccountEmail ? (
                <AuthErrorNotice>
                  You already have an account.{" "}
                  <Text accessibilityRole="link" style={g.linkText} onPress={() => router.replace({
                    pathname: "/sign-in", params: { email: existingAccountEmail },
                  })}>Sign in</Text>
                </AuthErrorNotice>
              ) : !!(error || validationNotice) && <AuthErrorNotice>{error || validationNotice}</AuthErrorNotice>}
              {!!params.notice && (
                <Text accessibilityLiveRegion="polite" style={g.body}>
                  {params.notice}
                </Text>
              )}
              {mode !== "reset" && (
                <AuthField
                  label="Email"
                  value={email}
                  onChange={(address) => {
                  setExistingAccountEmail("");
                  if (signupCodePending) {
                    recovery.clear();
                    setSignupCodePending(false);
                    setCode("");
                  }
                  setEmail(address);
                }}
                  error={emailError}
                  showErrorText={false}
                  disabled={busy}
                  onSubmit={mode === "forgot" ? submit : undefined}
                />
              )}
              {needsCode && (
                <AuthField
                  label="Verification code"
                  value={code}
                  onChange={setCode}
                  error={codeError}
                  showErrorText={false}
                  disabled={busy}
                  code
                  onSubmit={submit}
                />
              )}
              {mode === "verify" && verificationRequested && (
                <Pressable accessibilityRole="button" disabled={busy} style={g.textAction} onPress={() => {
                  if (!validEmail(normalizeEmail(email))) { setSubmitted(true); return; }
                  requestVerification();
                }}>
                  <Text style={g.linkText}>Resend verification code</Text>
                </Pressable>
              )}
              {needsPassword && (
                <AuthField
                  label={
                    mode === "signup"
                      ? "Create password"
                      : "Password"
                  }
                  value={password}
                  onChange={setPassword}
                  password
                  error={passwordError}
                  showErrorText={false}
                  disabled={busy}
                  onSubmit={mode === "signin" ? submit : undefined}
                />
              )}
              {choosingPassword && (
                <>
                  {passwordIssues.length > 0 && (
                    <View style={{ gap: 2 }}>
                      {passwordIssues.map((rule) => <Text key={rule} style={g.caption}>• {rule}</Text>)}
                    </View>
                  )}
                  <AuthField
                    label="Confirm password"
                    value={confirm}
                    onChange={setConfirm}
                    password
                    error={confirmError}
                    showErrorText={false}
                    disabled={busy}
                    onSubmit={submit}
                  />
                </>
              )}
              {mode === "signup" && (
                <View
                  style={[
                    g.choiceRow,
                    submitted && !agreed && g.fieldError,
                    { justifyContent: "flex-start", padding: 12 },
                  ]}
                >
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityLabel="Agree to the Terms and Conditions"
                    accessibilityState={{ checked: agreed }}
                    disabled={busy || !document}
                    onPress={() => setAgreedVersion(agreed ? undefined : document?.version)}
                    style={{
                      minWidth: 32,
                      minHeight: 32,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ fontSize: 20, color: theme.colors.rose }}>
                      {agreed ? "☑" : "☐"}
                    </Text>
                  </Pressable>
                  <Text style={[g.caption, { flex: 1 }]}>
                    I agree to the{" "}
                    <Text accessibilityRole="link" onPress={() => setLegal("terms")} style={g.linkText}>Terms and Conditions</Text>
                    {". Read the "}
                    <Text accessibilityRole="link" onPress={() => setLegal("privacy")} style={g.linkText}>Privacy Policy</Text>.

                  </Text>
                </View>
              )}
              {mode === "signup" && termsUnavailable && <Pressable accessibilityRole="button" onPress={reloadTerms}>
                <Text style={g.linkText}>Could not load the current Terms. Retry</Text>
              </Pressable>}
              {!!message && (
                <Text accessibilityLiveRegion="polite" style={g.body}>
                  {message}
                </Text>
              )}
              {mode === "reset" ? (
                <PasswordReset email={normalizeEmail(email)} codeInitiallySent
                  initialResendAfter={typeof params.resendAfter === "string" ? Number(params.resendAfter) : undefined}
                  onComplete={() => router.replace({ pathname: "/sign-in", params: {
                    email: normalizeEmail(email), notice: "Password updated. Sign in with your new password.",
                  } })}
                />
              ) : <AuthButton
                primary
                disabled={busy}
                label={
                  busy
                    ? "Please wait…"
                    : {
                        signup: signupCodePending ? "Verify email" : "Create account",
                        signin: "Sign in",
                        verify: verificationRequested ? "Verify email" : "Send verification code",
                        forgot: "Send verification code",
                      }[mode]
                }
                onPress={submit}
              />}

              {signupCodePending && (
                <AuthButton label="Resend verification code" disabled={busy} onPress={() =>
                  requestCode(async () => {
                    const { requested } = await requestRecoveryCode(email, "signup");
                    if (!requested) {
                      setSignupCodePending(false);
                      recovery.clear();
                      setCode("");
                      setExistingAccountEmail(normalizeEmail(email));
                      return;
                    }
                    recovery.clear();
                    setCode("");
                    setMessage("Check your email for your verification code.");
                  })
                } />
              )}

              {busy && (
                <ActivityIndicator
                  color={theme.colors.rose}
                  accessibilityLabel="Completing authentication"
                />
              )}
              {mode === "signin" && (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() =>
                    router.push({
                      pathname: "/forgot-password",
                      params: { email },
                    })
                  }
                  style={g.textAction}
                >
                  <Text style={g.linkText}>Forgot password?</Text>
                </Pressable>
              )}
              {social && (
                <>
                  <View style={g.authDivider}>
                    <View style={g.dividerLine} />
                    <Text style={g.caption}>or</Text>
                    <View style={g.dividerLine} />
                  </View>
                  <View style={g.row}>
                    <View style={{ flex: 1 }}>
                      <AuthButton
                        label="Google"
                        provider="google"
                        disabled={busy}
                        onPress={() => {
                          if (inFlight.current) return;
                          setGoogleLoading(true);
                          void run(() => signIn("Google")).finally(() => setGoogleLoading(false));
                        }}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <AuthButton
                        label="Apple"
                        provider="apple"
                        disabled={busy}
                        onPress={() => void run(() => signIn("SignInWithApple"))}
                      />
                    </View>
                  </View>
                  {mode === "signup" && (
                    <Pressable accessibilityRole="button" disabled={busy} onPress={() => router.replace("/sign-in")} style={g.textAction}>
                      <Text style={[g.linkText, { textAlign: "center" }]}>Already have an account? Sign in</Text>
                    </Pressable>
                  )}
                </>
              )}
              {resetShortcut.open && <DevAccountReset />}
              {social && <View style={{ gap: 8 }}>
                <Text accessibilityRole="link" style={g.linkText} onPress={() => router.push("/privacy")}>Privacy Policy</Text>
                <Text accessibilityRole="link" style={g.linkText} onPress={() => router.push("/terms")}>Terms of Service</Text>
                <HealthPrivacyLink />
              </View>}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
