import { userError } from "@/src/services/diagnostics";
import { LegalContent } from "./LegalContent";
import { useAuth } from "@/src/providers/AuthProvider";
import {
  AuthenticationError,
  confirmEmailAccount,
  confirmPasswordReset,
  createEmailAccount,
  requestPasswordReset,
  resendEmailCode,
} from "@/src/services/cognito";
import {
  normalizeEmail,
  passwordRequirements,
  validEmail,
  validPassword,
} from "@/utils/authValidation";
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
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  password?: boolean;
  error?: string;
  code?: boolean;
  disabled?: boolean;
  onSubmit?: () => void;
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
      {!!error && (
        <Text accessibilityRole="alert" style={g.errorText}>
          {error}
        </Text>
      )}
    </View>
  );
}
export function AuthForm({ mode }: { mode: Mode }) {
  const { session, signIn, signInWithEmail } = useAuth();
  const { styles: g, theme } = useAppTheme();
  const params = useLocalSearchParams<{ email?: string; notice?: string }>();
  const inFlight = useRef(false);
  const [email, setEmail] = useState(
    typeof params.email === "string" ? params.email : "",
  );
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [legal, setLegal] = useState<"terms" | "privacy" | null>(null);
  if (session) return <Redirect href="/" />;
  const emailError =
    submitted && !validEmail(normalizeEmail(email))
      ? "Enter a valid email address."
      : undefined;
  const needsPassword = ["signin", "signup", "reset"].includes(mode);
  const passwordError =
    submitted &&
    needsPassword &&
    (mode === "signin" ? !password : !validPassword(password))
      ? mode === "signin"
        ? "Enter your password."
        : passwordRequirements
      : undefined;
  const confirmError =
    submitted && ["signup", "reset"].includes(mode) && (!confirm || confirm !== password)
      ? confirm ? "Passwords must match." : "Confirm your password."
      : undefined;
  const codeError =
    submitted &&
    ["verify", "reset"].includes(mode) &&
    !/^\d{6,8}$/.test(code.trim())
      ? "Enter the code from your email."
      : undefined;
  async function run(work: () => Promise<unknown>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await work();
    } catch (e) {
      if (
        e instanceof AuthenticationError &&
        e.code === "UserNotConfirmedException"
      )
        router.push({
          pathname: "/verify-email",
          params: { email: normalizeEmail(email) },
        });
      else if (
        e instanceof AuthenticationError &&
        e.code === "PasswordResetRequiredException"
      )
        router.push({
          pathname: "/forgot-password",
          params: { email: normalizeEmail(email) },
        });
      else
        setError(
          e instanceof AuthenticationError
            ? mode === "signin" && ["NotAuthorizedException", "UserNotFoundException"].includes(e.code)
              ? "Email or password is incorrect."
              : e.message
            : userError(e, "Could not complete sign-in. Please try again."),
        );
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }
  function submit() {
    setSubmitted(true);
    setError("");
    if (
      (mode === "signup" && !agreed) ||
      !validEmail(normalizeEmail(email)) ||
      (needsPassword &&
        (mode === "signin" ? !password : !validPassword(password))) ||
      (["signup", "reset"].includes(mode) && (!confirm || confirm !== password)) ||
      (["verify", "reset"].includes(mode) && !/^\d{6,8}$/.test(code.trim()))
    )
      return;
    void run(async () => {
      const address = normalizeEmail(email);
      if (mode === "signup") {
        await createEmailAccount(address, password);
        await AsyncStorage.setItem(
          `crimson:terms-pending:${address}`,
          "yes",
        ).catch(() => {});
        setPassword("");
        setConfirm("");
        router.push({ pathname: "/verify-email", params: { email: address } });
      }
      if (mode === "signin") {
        const pendingSignup =
          (await AsyncStorage.getItem(`crimson:terms-pending:${address}`).catch(
            () => null,
          )) === "yes";
        await signInWithEmail(address, password, pendingSignup);
        if (pendingSignup)
          await AsyncStorage.removeItem(
            `crimson:terms-pending:${address}`,
          ).catch(() => {});
      }
      if (mode === "verify") {
        await confirmEmailAccount(address, code);
        router.replace({
          pathname: "/sign-in",
          params: {
            email: address,
            notice: "Email verified. You can now sign in.",
          },
        });
      }
      if (mode === "forgot") {
        await requestPasswordReset(address);
        router.push({
          pathname: "/reset-password",
          params: { email: address },
        });
      }
      if (mode === "reset") {
        await confirmPasswordReset(address, code, password);
        setPassword("");
        setConfirm("");
        router.replace({
          pathname: "/sign-in",
          params: {
            email: address,
            notice: "Password updated. Sign in with your new password.",
          },
        });
      }
    });
  }
  const missingSignupFields = mode === "signup" && submitted
    ? [emailError && "email", passwordError && "password", confirmError && "password confirmation", !agreed && "terms agreement"].filter(Boolean)
    : [];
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
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back to welcome"
              disabled={busy}
              onPress={() => router.replace("/welcome")}
              style={g.textAction}
            >
              <Text style={g.body}>‹ Back</Text>
            </Pressable>
            <View style={[g.card, g.authCard]}>
              <Text style={[g.sectionHeading, { textAlign: "center" }]}>
                Crimson Rhythm
              </Text>
              <Text
                accessibilityRole="header"
                style={[g.heading, { textAlign: "center", fontSize: 32 }]}
              >
                {titles[mode]}
              </Text>
              <Text style={[g.caption, { textAlign: "center" }]}>
                {mode === "signup"
                  ? "A little space to care for you."
                  : mode === "verify"
                    ? "Check your email for your confirmation code."
                    : mode === "forgot"
                      ? "We’ll email you a password reset code."
                      : mode === "reset"
                        ? "Enter your emailed code and choose a new password."
                        : "Choose how you want to sign-in."}
              </Text>
              {!!error && (
                <Text accessibilityRole="alert" style={g.errorText}>
                  {error}
                </Text>
              )}
              {missingSignupFields.length > 0 && (
                <Text accessibilityRole="alert" style={g.errorText}>
                  Check the highlighted fields: {missingSignupFields.join(", ")}.
                </Text>
              )}
              {!!params.notice && (
                <Text accessibilityLiveRegion="polite" style={g.body}>
                  {params.notice}
                </Text>
              )}
              <AuthField
                label="Email"
                value={email}
                onChange={setEmail}
                error={emailError}
                disabled={busy}
                onSubmit={mode === "forgot" ? submit : undefined}
              />
              {["verify", "reset"].includes(mode) && (
                <AuthField
                  label="Verification code"
                  value={code}
                  onChange={setCode}
                  error={codeError}
                  disabled={busy}
                  code
                  onSubmit={mode === "verify" ? submit : undefined}
                />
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
                  disabled={busy}
                  onSubmit={mode === "signin" ? submit : undefined}
                />
              )}
              {["signup", "reset"].includes(mode) && (
                <>
                  <AuthField
                    label="Confirm password"
                    value={confirm}
                    onChange={setConfirm}
                    password
                    error={confirmError}
                    disabled={busy}
                    onSubmit={submit}
                  />
                  <Text style={g.caption}>{passwordRequirements}</Text>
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
              {mode === "signup" && submitted && !agreed && (
                <Text accessibilityRole="alert" style={g.errorText}>
                  Agree above before creating an account.
                </Text>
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
                        signup: "Create account",
                        signin: "Sign in",
                        verify: "Verify email",
                        forgot: "Send reset code",
                        reset: "Save new password",
                      }[mode]
                }
                onPress={submit}
              />

              {busy && (
                <ActivityIndicator
                  color={theme.colors.rose}
                  accessibilityLabel="Completing authentication"
                />
              )}
              {mode === "verify" && (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => {
                    if (!validEmail(normalizeEmail(email))) {
                      setSubmitted(true);
                      return;
                    }
                    void run(async () => {
                      await resendEmailCode(email);
                      setMessage("A new confirmation code has been sent.");
                    });
                  }}
                  style={g.textAction}
                >
                  <Text style={g.linkText}>Resend verification code</Text>
                </Pressable>
              )}
              {mode === "reset" && (
                <Pressable
                  accessibilityRole="button"
                  disabled={busy}
                  onPress={() => {
                    if (!validEmail(normalizeEmail(email))) {
                      setSubmitted(true);
                      return;
                    }
                    void run(async () => {
                      await requestPasswordReset(email);
                      setMessage(
                        "If your account is eligible, a new reset code has been sent.",
                      );
                    });
                  }}
                  style={g.textAction}
                >
                  <Text style={g.linkText}>Resend reset code</Text>
                </Pressable>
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
                          void run(() =>
                            signIn(
                              "Google",
                              mode === "signup" ? "signup" : "login",
                              false,
                            ),
                          );
                        }}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <AuthButton
                        label="Apple"
                        provider="apple"
                        disabled={busy}
                        onPress={() => {
                          void run(() =>
                            signIn(
                              "SignInWithApple",
                              mode === "signup" ? "signup" : "login",
                              false,
                            ),
                          );
                        }}
                      />
                    </View>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    disabled={busy}
                    onPress={() =>
                      router.replace(
                        mode === "signup" ? "/sign-in" : "/sign-up",
                      )
                    }
                    style={g.textAction}
                  >
                    <Text style={[g.linkText, { textAlign: "center" }]}>
                      {mode === "signup"
                        ? "Already have an account? Sign in"
                        : "New here? Create an account"}
                    </Text>
                  </Pressable>
                </>
              )}
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
