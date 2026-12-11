import { DevAccountReset } from "./DevAccountReset";
import { createRecoveryAttempt, requestRecoveryCode } from "@/src/services/passwordRecovery";
import { userError } from "@/src/services/diagnostics";
import { LegalContent } from "./LegalContent";
import { useAuth } from "@/src/providers/AuthProvider";
import {
  AuthenticationError,
  confirmEmailAccount,
  createEmailAccount,
  resendEmailCode,
} from "@/src/services/cognito";
import {
  normalizeEmail,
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
  Modal,
  Platform,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { AuthButton } from "./AuthButton";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

type Mode = "signin" | "signup" | "verify" | "forgot" | "reset";
// Cognito signup sessions are short-lived and stay in memory across auth screens.
const pendingConfirmations = new Map<string, { session: string; expiresAt: number }>();
const resetUnavailableMessage = "Check your email address, or use Google or Apple if you signed up that way.";
const titles = {
  signin: "Hello lovely <3",
  signup: "Create your account",
  verify: "Verify your email",
  forgot: "Forgot your password?",
  reset: "Choose a new password",
};
export function AuthField({
  label,
  value,
  onChange,
  password = false,
  error,
  code = false,
  disabled = false,
  onSubmit,
  showErrorText = true,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  password?: boolean;
  error?: string;
  code?: boolean;
  disabled?: boolean;
  onSubmit?: () => void;
  showErrorText?: boolean;
}) {
  const { styles: g, theme } = useAppTheme();
  const [visible, setVisible] = useState(false);
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={g.label}>{label}</Text>
      <View
        style={[
          g.fieldFrame,
          focused && g.fieldFocused,
          !!error && g.fieldError,
        ]}
      >
        <TextInput
          accessibilityLabel={label}
          accessibilityHint={error}
          value={value}
          onChangeText={onChange}
          editable={!disabled}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          secureTextEntry={password && !visible}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType={
            code ? "number-pad" : password ? "default" : "email-address"
          }
          autoComplete={
            code
              ? "one-time-code"
              : password
                ? label.includes("Confirm") ||
                  label.includes("New") ||
                  label === "Create password"
                  ? "new-password"
                  : "current-password"
                : "email"
          }
          onSubmitEditing={onSubmit}
          returnKeyType={onSubmit ? "done" : "next"}
          maxLength={code ? 8 : password ? 256 : 254}
          placeholderTextColor={theme.colors.placeholder}
          style={g.fieldInput}
        />
        {password && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${visible ? "Hide" : "Show"} ${label.toLowerCase()}`}
            accessibilityState={{ expanded: visible }}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            disabled={disabled}
            onPress={() => setVisible(!visible)}
            style={g.fieldAccessory}
          >
            <Text style={g.caption}>{visible ? "Hide" : "Show"}</Text>
          </Pressable>
        )}
      </View>
      {!!error && showErrorText && (
        <Text accessibilityRole="alert" style={g.errorText}>
          {error}
        </Text>
      )}
    </View>
  );
}
export function AuthErrorNotice({ children }: { children: string }) {
  const { styles: g, theme } = useAppTheme();
  const color = theme.colors.danger;
  return (
    <View accessibilityRole="alert" accessibilityLiveRegion="polite" style={{
      borderColor: color, borderWidth: 1, borderRadius: theme.radius.sm,
      paddingHorizontal: 10, paddingVertical: 7, flexDirection: "row", alignItems: "center", gap: 9,
    }}>
      <View aria-hidden style={{
        borderWidth: 1, borderColor: color, borderRadius: 8, width: 16, height: 16,
        alignItems: "center", justifyContent: "center",
      }}>
        <Text style={{ color, fontSize: 11, lineHeight: 13, fontWeight: "700" }}>!</Text>
      </View>
      <View style={{ alignSelf: "stretch", width: 1, backgroundColor: color, opacity: 0.45 }} />
      <Text style={[g.errorText, { flex: 1 }]}>{children}</Text>
    </View>
  );
}

export function AuthForm({ mode }: { mode: Mode }) {
  const { session, signIn, signInWithEmail, signInVerifiedEmail } = useAuth();
  const { styles: g, theme } = useAppTheme();
  const params = useLocalSearchParams<{ email?: string; notice?: string; request?: string; purpose?: string }>();
  const inFlight = useRef(false);
  const [recovery] = useState(createRecoveryAttempt);
  const [email, setEmail] = useState(
    typeof params.email === "string" ? params.email : "",
  );
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [resetCodeVerified, setResetCodeVerified] = useState(false);
  const [verificationRequested, setVerificationRequested] = useState(params.request !== "1");
  const [nextCodeRequest, setNextCodeRequest] = useState(0);
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [signupCodePending, setSignupCodePending] = useState(false);
  const [legal, setLegal] = useState<"terms" | "privacy" | null>(null);
  if (session) return <Redirect href="/" />;
  const emailError =
    submitted && !validEmail(normalizeEmail(email))
      ? "Enter a valid email address."
      : undefined;
  const choosingPassword = mode === "signup" || (mode === "reset" && resetCodeVerified);
  const needsPassword = mode === "signin" || choosingPassword;
  const needsCode = (mode === "verify" && verificationRequested) || (mode === "reset" && !resetCodeVerified) || signupCodePending;
  const passwordIssues = choosingPassword ? missingPasswordRules(password) : [];
  const passwordError = submitted ? (
    mode === "signin" && !password ? "Enter your password."
      : passwordIssues.length ? "Complete the password requirements below." : undefined
  ) : undefined;
  const confirmError = submitted && choosingPassword && (!confirm || confirm !== password)
    ? confirm ? "Passwords must match." : "Confirm your password." : undefined;
  const validCode = (mode === "reset" || signupCodePending ? /^\d{8}$/ : /^\d{6}$/).test(code.trim());
  const codeError = submitted && needsCode && !validCode ? "Enter the code from your email." : undefined;
  async function run(work: () => Promise<unknown>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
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
      } else if (e instanceof AuthenticationError && mode === "reset" && e.code === "InvalidResetGrant") {
        setResetCodeVerified(false);
        setCode("");
        setSubmitted(false);
        setError(e.message);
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
          await signInWithEmail(address, password, agreed);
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
              setError("You already have an account. Sign in.");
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
        await AsyncStorage.setItem(`crimson:terms-pending:${address}`, "yes").catch(() => {});
        setPassword("");
        setConfirm("");
        router.push({ pathname: "/verify-email", params: { email: address } });
      }
      if (mode === "signin") {
        const pendingSignup = (await AsyncStorage.getItem(`crimson:terms-pending:${address}`).catch(() => null)) === "yes";
        await signInWithEmail(address, password, pendingSignup);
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
            const terms = (await AsyncStorage.getItem(`crimson:terms-pending:${address}`).catch(() => null)) === "yes";
            await signInVerifiedEmail(address, Session, terms);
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
        router.push({ pathname: "/reset-password", params: { email: address } });
      }
      if (mode === "reset") {
        if (!resetCodeVerified) {
          await recovery.verify(address, code);
          setResetCodeVerified(true);
          setSubmitted(false);
          return;
        }
        await recovery.complete(address, code, password);
        setCode("");
        setPassword("");
        setConfirm("");
        router.replace({
          pathname: "/sign-in",
          params: { email: address, notice: "Password updated. Sign in with your new password." },
        });
      }
    });
  }
  const validationNotice = [
    emailError, passwordError, confirmError, codeError,
    mode === "signup" && submitted && !agreed ? "Agree above before creating an account." : undefined,
  ].filter(Boolean).join(" ");
  const social = mode === "signin" || mode === "signup";
  return (
    <SafeAreaView style={g.screen}>
      {legal && <Modal visible animationType="none" onRequestClose={() => setLegal(null)}>
        <SafeAreaView style={g.screen}>
          <View style={{ alignItems: "flex-end", paddingHorizontal: 16 }}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close legal document" onPress={() => setLegal(null)} style={{ padding: 14 }}><Text style={g.heading}>×</Text></Pressable>
          </View>
          <ScrollView contentContainerStyle={g.content}><LegalContent terms={legal === "terms"} /></ScrollView>
        </SafeAreaView>
      </Modal>}

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={g.authPage}
        >
          <View style={g.authContainer}>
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
                {mode === "reset" && !resetCodeVerified ? "Verify your email" : titles[mode]}
              </Text>
              <Text style={[g.caption, { textAlign: "center" }]}>
                {mode === "signup"
                  ? "A little space to care for you."
                  : mode === "verify"
                    ? verificationRequested ? "Check your email for your confirmation code." : "Enter the email you used to sign up."
                    : mode === "forgot"
                      ? "Enter your email to request a password reset."
                      : mode === "reset"
                        ? resetCodeVerified ? "Choose a new password." : "Enter the verification code from your email."
                        : "Choose how you want to sign-in."}
              </Text>
              {mode === "signin" && (
                <AuthButton label="New here? Get started" disabled={busy} onPress={() => router.push("/sign-up")} />
              )}
              {!!(error || validationNotice) && <AuthErrorNotice>{error || validationNotice}</AuthErrorNotice>}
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
              {mode === "reset" && !resetCodeVerified && (
                <Pressable accessibilityRole="button" disabled={busy} style={g.textAction} onPress={() => {
                  if (!validEmail(normalizeEmail(email))) {
                    router.replace({ pathname: "/forgot-password", params: { email } });
                    return;
                  }
                  requestCode(async () => {
                    const { requested } = await requestRecoveryCode(email);
                    if (!requested) {
                      router.replace({ pathname: "/forgot-password", params: { email, notice: resetUnavailableMessage } });
                      return;
                    }
                    recovery.clear();
                    setCode("");
                    setSubmitted(false);
                    setMessage("Check your email for your new verification code.");
                  });
                }}>
                  <Text style={g.linkText}>Resend verification code</Text>
                </Pressable>
              )}
              {needsPassword && (
                <AuthField
                  label={
                    mode === "signup"
                      ? "Create password"
                      : mode === "reset"
                        ? "New password"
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
                    accessibilityLabel="Agree to the Terms and Conditions and Privacy Policy"
                    accessibilityState={{ checked: agreed }}
                    disabled={busy}
                    onPress={() => setAgreed((value) => !value)}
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
                    {" and "}
                    <Text accessibilityRole="link" onPress={() => setLegal("privacy")} style={g.linkText}>Privacy Policy</Text>.

                  </Text>
                </View>
              )}
              {!!message && (
                <Text accessibilityLiveRegion="polite" style={g.body}>
                  {message}
                </Text>
              )}
              <AuthButton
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
                        reset: resetCodeVerified ? "Save new password" : "Verify code",
                      }[mode]
                }
                onPress={submit}
              />

              {signupCodePending && (
                <AuthButton label="Resend verification code" disabled={busy} onPress={() =>
                  requestCode(async () => {
                    await requestRecoveryCode(email, "signup");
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
                        onPress={() => void run(() => signIn("Google"))}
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
              {social && <DevAccountReset />}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
