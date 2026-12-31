import { useEffect, useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { usePanelNavigationGuard } from "./PanelNavigationGuard";
import { ApiError } from "@/src/services/api";
import { AuthenticationError } from "@/src/services/cognito";
import { userError } from "@/src/services/diagnostics";
import { createRecoveryAttempt, getPasswordSignInMethods, requestRecoveryCode } from "@/src/services/passwordRecovery";
import { passwordRequirements, passwordResetResendDelayMs, validEmail, validPassword } from "@/utils/authValidation";
import { AuthButton } from "./AuthButton";
import { AuthErrorNotice, AuthField } from "./AuthFields";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

export const resetUnavailableMessage =
  "Check your email address, or use Google or Apple if you signed up that way.";

export function AccountPasswordReset({ email, token, visible, onComplete }: {
  email: string;
  token: string;
  visible: boolean;
  onComplete: () => void | Promise<void>;
}) {
  const { styles } = useAppTheme();
  const [check, retry] = useState(0);
  const [methods, setMethods] = useState<Awaited<ReturnType<typeof getPasswordSignInMethods>>["methods"]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    void getPasswordSignInMethods(token).then(
      result => { if (active) setMethods(result.methods); },
      () => { if (active) setFailed(true); },
    );
    return () => { active = false; };
  }, [token, check]);

  if (methods?.includes("native")) {
    return <PasswordReset email={email} token={token} visible={visible} onComplete={onComplete} />;
  }
  if (failed || methods?.length === 0) {
    return <View style={{ gap: 12 }}>
      <AuthErrorNotice>We couldn’t verify how you sign in. Please try again.</AuthErrorNotice>
      <AuthButton label="Retry" onPress={() => {
        setFailed(false);
        setMethods(undefined);
        retry(previous => previous + 1);
      }} />
    </View>;
  }
  if (!methods) {
    return <Text accessibilityLiveRegion="polite" style={styles.caption}>Checking your sign-in methods…</Text>;
  }
  const google = methods.includes("google"), apple = methods.includes("apple");
  const provider = google && apple ? "Google or Apple" : google ? "Google" : "Apple";
  return <Text style={styles.body}>
    {google && apple
      ? `You sign in with ${provider}. To change your password, go to the account settings for the provider you use.`
      : `You sign in with ${provider}. To change your password, go to your ${provider} account settings.`}
  </Text>;
}

export function PasswordReset({ email, token, visible = true, codeInitiallySent = false, initialResendAfter, onComplete }: {
  email: string;
  token?: string;
  visible?: boolean;
  codeInitiallySent?: boolean;
  onComplete: () => void | Promise<void>;
  initialResendAfter?: number;
}) {
  const { styles } = useAppTheme();
  const [stage, setStage] = useState<"send" | "verify" | "password">(codeInitiallySent ? "verify" : "send");
  const [resendAfter, setResendAfter] = useState(() => {
    const now = Date.now();
    return !token && codeInitiallySent && initialResendAfter && Number.isFinite(initialResendAfter)
      ? Math.min(initialResendAfter, now + passwordResetResendDelayMs) : 0;
  });
  const [resendSeconds, setResendSeconds] = useState(() => Math.max(0, Math.ceil((resendAfter - Date.now()) / 1000)));
  useEffect(() => {
    if (resendAfter <= Date.now()) return;
    const timer = setInterval(() => {
      const remaining = Math.max(0, Math.ceil((resendAfter - Date.now()) / 1000));
      setResendSeconds(remaining);
      if (!remaining) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [resendAfter]);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [recovery] = useState(createRecoveryAttempt);
  const inFlight = useRef(false);
  const active = useRef(false);
  const navigationGuard = usePanelNavigationGuard();
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const [previousVisibility, setPreviousVisibility] = useState(visible);
  if (previousVisibility !== visible) {
    setPreviousVisibility(visible);
    if (!visible) {
      setPassword("");
      setConfirm("");
    }
  }

  async function submit(action: typeof stage) {
    if (inFlight.current || (action === "send" && Date.now() < resendAfter)) return;
    setError("");
    if (!token && !validEmail(email)) {
      setError("Enter a valid email address.");
      return;
    }
    if (action === "verify" && !/^\d{8}$/.test(code.trim())) {
      setError("Enter the eight-digit code from your email.");
      return;
    }
    if (action === "password" && (!validPassword(password) || password !== confirm)) {
      setError(password !== confirm ? "Passwords must match." : passwordRequirements);
      return;
    }
    inFlight.current = true;
    const releaseNavigation = token ? navigationGuard(() => {}) : undefined;
    setBusy(true);
    try {
      if (action === "send") {
        const { requested } = await requestRecoveryCode(email, "reset", token);
        if (!requested) {
          setError(resetUnavailableMessage);
          return;
        }
        if (!token) {
          setResendAfter(Date.now() + passwordResetResendDelayMs);
          setResendSeconds(passwordResetResendDelayMs / 1000);
        }
        recovery.clear();
        setCode("");
        setStage("verify");
      } else if (action === "verify") {
        await recovery.verify(email, code, "reset", token);
        setStage("password");
      } else {
        await recovery.complete(email, code, password, "reset", token);
        setPassword("");
        setConfirm("");
        if (active.current) await onComplete();
      }
    } catch (problem) {
      if (problem instanceof AuthenticationError && problem.code === "InvalidResetGrant") {
        setStage("verify");
        setCode("");
        setPassword("");
        setConfirm("");
      }
      setError(problem instanceof AuthenticationError ? problem.message
        : problem instanceof ApiError && problem.status === 429 ? "Too many requests. Please wait before trying again."
        : userError(problem, "Could not complete this request. Please try again."));
    } finally {
      inFlight.current = false;
      releaseNavigation?.();
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 12 }}>
      <Text style={styles.caption}>
        {stage === "send" ? "Request a code for your email sign-in."
          : stage === "verify" ? (token ? "Enter the verification code from your email."
            : "If an account exists for this email, you’ll receive a verification code. Enter it here.")
          : "Choose and confirm a new password."}
      </Text>
      {!!error && <AuthErrorNotice>{error}</AuthErrorNotice>}
      {stage === "verify" && <>
        <AuthField label="Verification code" value={code} onChange={setCode} code disabled={busy}
          onSubmit={() => void submit("verify")} />
        <Pressable accessibilityRole="button" disabled={busy || resendSeconds > 0} style={styles.textAction}
          onPress={() => void submit("send")}>
          <Text style={resendSeconds > 0 ? styles.caption : styles.linkText}>
            {resendSeconds > 0 ? `Please wait ${resendSeconds} seconds before requesting another code.` : "Resend verification code"}
          </Text>
        </Pressable>
      </>}
      {stage === "password" && <>
        <AuthField label="New password" value={password} onChange={setPassword} password disabled={busy} />
        <AuthField label="Confirm password" value={confirm} onChange={setConfirm} password disabled={busy}
          onSubmit={() => void submit("password")} />
        <Text style={styles.caption}>{passwordRequirements}</Text>
      </>}
      <AuthButton primary disabled={busy}
        label={busy ? "Please wait…" : { send: "Send verification code", verify: "Verify code", password: "Save new password" }[stage]}
        onPress={() => void submit(stage)} />
    </View>
  );
}
