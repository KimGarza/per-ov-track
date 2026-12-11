import { useRef, useState } from "react";
import { Pressable, View } from "react-native";
import { ApiError } from "@/src/services/api";
import { AuthenticationError } from "@/src/services/cognito";
import { userError } from "@/src/services/diagnostics";
import { createRecoveryAttempt, requestRecoveryCode } from "@/src/services/passwordRecovery";
import { passwordRequirements, validEmail, validPassword } from "@/utils/authValidation";
import { AuthButton } from "./AuthButton";
import { AuthErrorNotice, AuthField } from "./AuthFields";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

export const resetUnavailableMessage =
  "Check your email address, or use Google or Apple if you signed up that way.";

export function PasswordReset({ email, codeInitiallySent = false, onComplete, onUnavailable }: {
  email: string;
  codeInitiallySent?: boolean;
  onComplete: () => void | Promise<void>;
  onUnavailable?: () => void;
}) {
  const { styles } = useAppTheme();
  const [stage, setStage] = useState<"send" | "verify" | "password">(codeInitiallySent ? "verify" : "send");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [recovery] = useState(createRecoveryAttempt);
  const inFlight = useRef(false);

  async function submit(action: typeof stage) {
    if (inFlight.current) return;
    setError("");
    if (!validEmail(email)) {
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
    setBusy(true);
    try {
      if (action === "send") {
        const { requested } = await requestRecoveryCode(email);
        if (!requested) {
          setError(resetUnavailableMessage);
          return;
        }
        recovery.clear();
        setCode("");
        setStage("verify");
      } else if (action === "verify") {
        await recovery.verify(email, code);
        setStage("password");
      } else {
        await recovery.complete(email, code, password);
        setPassword("");
        setConfirm("");
        await onComplete();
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
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: 12 }}>
      <Text style={styles.caption}>
        {stage === "send" ? "Request a code for your email sign-in."
          : stage === "verify" ? "Enter the verification code from your email."
          : "Choose and confirm a new password."}
      </Text>
      {!!error && <AuthErrorNotice>{error}</AuthErrorNotice>}
      {stage === "verify" && <>
        <AuthField label="Verification code" value={code} onChange={setCode} code disabled={busy}
          onSubmit={() => void submit("verify")} />
        <Pressable accessibilityRole="button" disabled={busy} style={styles.textAction}
          onPress={() => void submit("send")}>
          <Text style={styles.linkText}>Resend verification code</Text>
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
      {onUnavailable && <Pressable accessibilityRole="button" disabled={busy} style={styles.textAction} onPress={onUnavailable}>
        <Text style={styles.linkText}>Change email address</Text>
      </Pressable>}
    </View>
  );
}
