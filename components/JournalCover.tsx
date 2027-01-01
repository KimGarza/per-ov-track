import { setStringAsync } from "expo-clipboard";
import { useDevShortcut } from "@/hooks/useDevShortcut";
import { journalDiagnosticText } from "@/src/services/journalDiagnostics";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, View, useWindowDimensions } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { SafeAreaView } from "react-native-safe-area-context";
import { Text } from "./Themed";
import { ActionButton } from "./ActionButton";
import { ThemedInput } from "./ThemedInput";
import { useAppTheme } from "./ThemeProvider";
import type { useEncryptedJournal } from "@/hooks/useEncryptedJournal";
import { newRecovery, validJournalPassword, journalPasswordRequirement } from "@/src/services/journalCrypto";
import { simulateJournal, type JournalFault } from "@/src/services/sync/engine";
import { useAuth } from "@/src/providers/AuthProvider";
import { useSync } from "@/src/providers/SyncProvider";
import { FaithBackdrop } from "./FaithBackdrop";
import { JournalHeader, journalPaperWidth, journalIsCompact, journalTopGap } from "./JournalHeader";
import { bookLeftInset, bookRatio, bookTopInset } from "./JournalSpread";

type Journal = ReturnType<typeof useEncryptedJournal>;
const paper = require("../assets/images/grace-and-bloom/paper-texture.png");
const gold = {
  cover: require("../assets/images/grace-and-bloom/closed-journal.webp"),
  key: require("../assets/images/grace-and-bloom/journal-key.webp"),
  lock: require("../assets/images/grace-and-bloom/journal-lock.webp"),
};
const silver = {
  cover: require("../assets/images/gothic-sanctuary/closed-journal.webp"),
  key: require("../assets/images/gothic-sanctuary/journal-key.webp"),
  lock: require("../assets/images/gothic-sanctuary/journal-lock.webp"),
};

function Eye({ shown, onPress, compact = false, height = 44 }: { shown: boolean; onPress: () => void; compact?: boolean; height?: number }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={shown ? "Hide password" : "Show password"} onPress={onPress}
    hitSlop={compact ? { left: 6, right: 6 } : undefined}
    style={{ minWidth: compact ? 28 : 40, minHeight: height, alignItems: "center", justifyContent: "center" }}>
    <Svg width={20} height={20} viewBox="0 0 24 24" aria-hidden>
      <Path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" stroke="#604538" strokeWidth={1.7} fill="none" />
      <Circle cx={12} cy={12} r={3} stroke="#604538" strokeWidth={1.7} fill="none" />
      {shown && <Path d="M3 3 21 21" stroke="#604538" strokeWidth={1.7} />}
    </Svg>
  </Pressable>;
}

export function JournalCover({ journal, onClose, onUnlockAttempt, onUnlockFailed, animating }: {
  journal: Journal; onClose: () => void; onUnlockAttempt: () => void; onUnlockFailed: () => void; animating: boolean;
}) {
  const testing = useDevShortcut(true, true);
  const { styles: g, theme, name } = useAppTheme();
  const window = useWindowDimensions();
  const [viewport, setViewport] = useState({ width: window.width, height: window.height });
  const width = journalPaperWidth(viewport.width, viewport.height);
  // Match the visible hardcover height to the open spread (1033/1170).
  // The closed illustrations include a ribbon below the hardcover.
  const openHeight = width / bookRatio;
  const naturalCoverHeight = openHeight * (1033 / 1170) / (name === "sanctuary" ? 1260 / 1448 : 1205 / 1448);
  const compact = journalIsCompact(viewport.width);
  const naturalCoverWidth = compact ? Math.max(1, width - 4) : Math.min(width - 4, naturalCoverHeight * 1086 / 1448 * 1.04);
  const artwork = name === "sanctuary" ? silver : gold;
  // Both illustrations place the window on the centerline; it ends at ~53%
  // of the image. Anchor the field independently of its unlock button.
  const passwordHeight = 46;
  const keyHeight = passwordHeight + 8;
  const [secret, setSecret] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [code, setCode] = useState("");
  const [recover, setRecover] = useState(false);
  const [copied, setCopied] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [glow] = useState(() => new Animated.Value(0));
  const [opening] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!animating) return;
    let active = true;
    let animation: Animated.CompositeAnimation | undefined;
    void AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
      if (!active || reduced) return;
      animation = Animated.sequence([
        Animated.timing(glow, { toValue: 1, duration: 270, useNativeDriver: true }),
        Animated.parallel([
          Animated.timing(opening, { toValue: 1, duration: 450, useNativeDriver: true }),
          Animated.timing(glow, { toValue: 0, duration: 450, useNativeDriver: true }),
        ]),
      ]);
      animation.start();
    }).catch(() => {});
    return () => { active = false; animation?.stop(); };
  }, [animating, glow, opening]);
  const { panel } = journal;
  const setup = panel === "create" || panel === "change" || recover;
  const failed = journal.keyError || journal.migrationError;
  const normal = !failed && !recover && (panel === "unlock" || unlocking || animating);
  const creating = !failed && panel === "create" && !code;
  // On narrow devices two fields need a little more room than a single unlock
  // field. Keep the whole cover proportional rather than letting fields overflow.
  const proportionalHeight = naturalCoverWidth * 1448 / 1086;
  const coverHeight = creating && !compact ? Math.min(Math.max(naturalCoverHeight, 340), (viewport.width - 24) * 1448 / 1086) : proportionalHeight;
  const coverWidth = creating ? coverHeight * 1086 / 1448 : naturalCoverWidth;
  const keyWidth = Math.min(36, coverWidth * 0.15);
  const lockSize = coverWidth * 0.105;
  const createHeight = coverHeight < 405 ? 34 : 42;
  const createGap = coverHeight < 405 ? 4 : 7;
  const createFont = coverWidth < 300 ? 11 : 14;
  const missingPassword = submitted && !validJournalPassword(password);
  const mismatched = submitted && password !== confirmation;
  const field = (label: string, value: string, change: (input: string) => void) => <View>
    <Text style={g.label}>{label}</Text>
    <ThemedInput journal accessibilityLabel={label} editable={!busy} secureTextEntry={!show} value={value} maskWithAsterisks
      onChangeText={change} autoCapitalize="none" autoCorrect={false}
      frameStyle={{ backgroundColor: "#EAD9B7" }} texture={paper}
      style={{ color: "#4C3329", paddingHorizontal: 7 }}
      error={label === "Confirm password" ? mismatched : label.includes("journal password") && missingPassword}
      accessory={<Eye shown={show} onPress={() => setShow(!show)} />} />
  </View>;

  async function submit() {
    if (busy || animating || (panel === "loading")) return;
    setError("");
    if (setup) {
      setSubmitted(true);
      const validation = journal.trace.start("Validate journal password and confirmation");
      if (!validJournalPassword(password) || password !== confirmation) {
        journal.trace.fail(validation, new Error("Journal password validation failed"));
        return;
      }
      journal.trace.pass(validation);
    }
    if (panel !== "create" && !secret) return;
    setBusy(true);
    try {
      if (setup && !code) {
        setCopied(false);
        setCode(await journal.trace.run("Generate recovery code", newRecovery));
        setShow(false);
        return;
      }
      if (normal) { setUnlocking(true); onUnlockAttempt(); }
      await journal.submit(secret, password, code, recover);
    } catch {
      setUnlocking(false); onUnlockFailed();
      setError(setup ? "Couldn’t finish setup. Check your credentials and connection. Reload if another device made changes."
        : "Incorrect password or recovery code. Please try again.");
    } finally { setBusy(false); }
  }

  return <View {...testing.tapProps} onLayout={({ nativeEvent: { layout } }) => setViewport({ width: layout.width, height: layout.height })}
    style={g.screen}>
    {name !== "grace" && <FaithBackdrop />}
    <SafeAreaView style={{ flex: 1 }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View {...testing.tapProps} style={{ width: "100%", maxWidth: width + 24, alignSelf: "center", flex: 1 }}>
          <JournalHeader width={width} inset={width * bookLeftInset(name)} onClose={onClose} busy={busy || animating} />
          <ScrollView {...testing.tapProps} showsVerticalScrollIndicator={false} showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ alignItems: "center", paddingHorizontal: 3, paddingTop: journalTopGap(viewport.height) + (compact ? 82 : 44), paddingBottom: 16 }}>
            <Animated.View style={{ alignSelf: "center", width: coverWidth, height: coverHeight,
              marginTop: openHeight * bookTopInset(name) - coverHeight * 0.026,
              opacity: opening.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }),
              transform: [{ scaleX: opening.interpolate({ inputRange: [0, 1], outputRange: [1, 1.8] }) }] }}>
              <Image source={artwork.cover} resizeMode="contain" accessible={false} style={{ width: "100%", height: "100%" }} />
              <View pointerEvents="none" style={{ position: "absolute", right: "11%", top: "44%", width: lockSize, height: lockSize }}>
                <Animated.View style={{ position: "absolute", inset: "10%", borderRadius: 100, backgroundColor: name === "sanctuary" ? "#E7E2FF" : "#FFDA82", opacity: glow, boxShadow: "0 0 24px 12px #FFE6AE" }} />
                <Image source={artwork.lock} resizeMode="contain" accessible={false} style={{ width: "100%", height: "100%" }} />
              </View>
              {normal && <View style={{ position: "absolute", top: "56%", left: "25%", width: "50%", gap: 5 }}>
                <View style={{ minHeight: passwordHeight, justifyContent: "center" }}>
                  <ThemedInput journal testID="journal-cover-password" maskWithAsterisks accessibilityLabel="Password" placeholder="Password" placeholderTextColor="#725748"
                    editable={!busy && !animating && panel === "unlock"} secureTextEntry={!show} value={secret}
                    autoCapitalize="none" autoCorrect={false} onChangeText={setSecret}
                    onSubmitEditing={() => { void submit(); }} returnKeyType="go"
                    frameStyle={{ backgroundColor: "#EAD9B7", minHeight: passwordHeight }} texture={paper}
                    style={{ color: "#4C3329", paddingHorizontal: 7, fontSize: coverWidth < 220 ? 12 : 15, paddingVertical: 8 }}
                    accessory={<Eye shown={show} compact={coverWidth < 220} onPress={() => setShow(!show)} />} />
                  <Pressable accessibilityRole="button" accessibilityLabel="Unlock journal" disabled={busy || animating || panel !== "unlock" || !secret}
                    onPress={() => { void submit(); }} hitSlop={5}
                    style={{ position: "absolute", left: "100%", marginLeft: 4, top: (passwordHeight - keyHeight) / 2, width: keyWidth, height: keyHeight, alignItems: "center", justifyContent: "center" }}>
                    <Animated.View pointerEvents="none" style={{ position: "absolute", inset: 2, borderRadius: 24, backgroundColor: "#FFE6AE", opacity: glow, boxShadow: "0 0 12px 4px #FFE6AE" }} />
                    <Image source={artwork.key} resizeMode="contain" accessible={false} style={{ width: "100%", height: "100%" }} />
                  </Pressable>
                </View>
                <Text accessibilityRole="link" onPress={() => { if (!busy && !animating) { setSecret(""); setError(""); setRecover(true); } }}
                  style={{ color: "#FFF2DF", fontSize: coverWidth < 220 ? 10 : 12, textAlign: "right", textDecorationLine: "underline" }}>Use recovery code</Text>
              </View>}
              {creating && <View style={{ position: "absolute", top: "55%", left: "24%", width: "52%", gap: createGap }}>
                {([
                  { label: "Create journal password", value: password, change: setPassword, error: missingPassword },
                  { label: "Confirm password", value: confirmation, change: setConfirmation, error: mismatched },
                ]).map(({ label, value, change, error: invalid }, index) => <View key={label} style={{ height: createHeight }}>
                  <ThemedInput journal maskWithAsterisks maskHeight={createHeight - 2} maskFontSize={createFont}
                    accessibilityLabel={label} placeholder={index === 0 && coverWidth < 420 ? "Create password" : label} placeholderTextColor="#725748"
                    editable={!busy} secureTextEntry={!show} value={value} autoCapitalize="none" autoCorrect={false}
                    onChangeText={change} onSubmitEditing={index === 1 ? () => { void submit(); } : undefined}
                    returnKeyType={index === 1 ? "go" : "next"} error={invalid}
                    frameStyle={{ backgroundColor: "#EAD9B7", minHeight: createHeight, height: createHeight }} texture={paper}
                    style={{ color: "#4C3329", paddingHorizontal: 7, paddingVertical: 0, fontSize: createFont }}
                    accessory={<Eye shown={show} compact height={createHeight - 2} onPress={() => setShow(!show)} />} />
                  {index === 1 && <Pressable accessibilityRole="button" accessibilityLabel="Continue journal password setup" disabled={busy}
                    onPress={() => { void submit(); }} hitSlop={5} style={{ position: "absolute", left: "100%", marginLeft: 4,
                      top: -3, width: Math.min(30, coverWidth * 0.08), height: createHeight + 6, justifyContent: "center" }}>
                    <Image source={artwork.key} resizeMode="contain" accessible={false} style={{ width: "100%", height: "100%" }} />
                  </Pressable>}
                </View>)}
              </View>}
            </Animated.View>
            {normal && !!error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
            {creating && <View style={{ width: "100%", maxWidth: 420, gap: 2 }}>
              {missingPassword && <Text accessibilityRole="alert" style={g.errorText}>• {journalPasswordRequirement}</Text>}
              {mismatched && <Text accessibilityRole="alert" style={g.errorText}>• The passwords don’t match.</Text>}
              {!!error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
            </View>}
            {!normal && !creating && <View style={{ width: "100%", maxWidth: 420, gap: 10 }}>
              {failed ? <>
                <Text style={g.caption}>Couldn’t finish loading your journal. Your saved pages are preserved.</Text>
                <ActionButton onPress={() => { setUnlocking(false); onUnlockFailed(); void journal.retry(); }}>Retry</ActionButton>
              </> : panel === "loading" ? <Text style={g.caption}>Preparing your journal…</Text> : <>
                {code ? <>
                  <Text style={g.label}>Save your new recovery code</Text>
                  <Text selectable style={g.body}>{code}</Text>
                  <ActionButton variant="quiet" onPress={() => {
                    void setStringAsync(code).then((success: boolean) => { if (!success) throw Error("Clipboard unavailable"); setCopied(true); })
                      .catch(() => setError("Select the code and copy it manually."));
                  }}>{copied ? "Copied" : "Copy recovery code"}</ActionButton>
                  <Text style={g.caption}>Keep it somewhere private. If you lose both your password and code and have no unlocked device, we can’t recover your journal.</Text>
                  {panel !== "create" && <Text style={g.caption}>This replaces your previous password and recovery code after verification.</Text>}
                  <ActionButton variant="quiet" disabled={busy} onPress={() => setCode("")}>Back</ActionButton>
                </> : <>
                  {panel !== "create" && field(panel === "legacy" ? "Previous recovery code" : recover ? "Recovery code" : "Password", secret, setSecret)}
                  {setup && <>
                    {field(panel === "create" ? "Create journal password" : "New journal password", password, setPassword)}
                    {field("Confirm password", confirmation, setConfirmation)}
                    {missingPassword && <Text accessibilityRole="alert" style={g.errorText}>• {journalPasswordRequirement}</Text>}
                    {mismatched && <Text accessibilityRole="alert" style={g.errorText}>• The passwords don’t match.</Text>}
                  </>}
                </>}
                <ActionButton disabled={busy || (panel !== "create" && !secret)} onPress={() => { void submit(); }}>
                  {busy ? "Please wait…" : code ? "I saved my code and understand" : setup ? "Continue" : "Recover older pages"}
                </ActionButton>
                {recover && !code && <ActionButton variant="quiet" disabled={busy} onPress={() => { setSecret(""); setError(""); setRecover(false); }}>Use password</ActionButton>}
                {!!error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
              </>}
            </View>}
            {journal.diagnosticsEnabled && <JournalDiagnosticPanel journal={journal} />}
            {testing.open && <JournalTesting journal={journal} onClose={testing.close} showDiagnostics={false} />}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  </View>;
}

export function JournalDiagnosticPanel({ journal }: { journal: Journal }) {
  const { styles: g } = useAppTheme();
  const [now, setNow] = useState(Date.now);
  const [copyMessage, setCopyMessage] = useState("");
  const running = journal.diagnosticSteps.some(step => step.state === "running");
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);
  if (!journal.diagnosticsEnabled) return null;
  return <View style={[g.card, { width: "100%", maxWidth: 420, gap: 8, marginTop: 12 }]}>
    <Text style={g.label}>Journal diagnostics · DEV only</Text>
    <Text style={g.caption}>Steps and elapsed time. A step waiting over 30 seconds may be stalled. No private journal content is logged.</Text>
    {journal.diagnosticSteps.map(step => {
      const elapsed = Math.max(0, ((step.ended ?? Math.max(now, step.started)) - step.started) / 1000);
      const waiting = step.state === "running" && elapsed >= 30;
      const symbol = step.state === "passed" ? "✓" : step.state === "failed" ? "✕" : step.state === "cancelled" ? "–" : "…";
      return <View key={step.id} style={{ gap: 2 }} accessibilityLabel={step.label + ": " + step.state}>
        <Text style={step.state === "failed" ? g.errorText : g.body}>
          <Text style={{ color: step.state === "passed" ? "#27834B" : step.state === "failed" ? "#B91C1C" : waiting ? "#A16207" : undefined }}>{symbol} </Text>
          {step.label} · {elapsed.toFixed(1)}s{step.progress === undefined ? "" : " · " + step.progress + "%"}
          {waiting ? " · STILL WAITING" : ""}
        </Text>
        {!!step.detail && <Text selectable style={step.state === "failed" ? g.errorText : g.caption}>{step.detail}</Text>}
      </View>;
    })}
    {running && <Text style={g.caption}>If the timer itself stops updating, the JavaScript thread may be blocked. Do not retry a vault write while it is pending.</Text>}
    <ActionButton variant="quiet" disabled={!journal.diagnosticSteps.length} onPress={() => {
      void setStringAsync(journalDiagnosticText(journal.diagnosticSteps, Date.now())).then((ok: boolean) => setCopyMessage(ok ? "Diagnostics copied." : "Could not copy diagnostics."))
        .catch(() => setCopyMessage("Could not copy diagnostics."));
    }}>Copy diagnostics</ActionButton>
    {!!copyMessage && <Text style={g.caption}>{copyMessage}</Text>}
  </View>;
}

export function JournalTesting({ journal, onClose, showDiagnostics = true }: { journal: Journal; onClose: () => void; showDiagnostics?: boolean }) {
  const [message, setMessage] = useState("");
  const { store, retry, status } = useSync();
  const { requireTerms } = useAuth();
  const { styles: g } = useAppTheme();
  const buttons: [string, JournalFault | "resume"][] = [
    ["Simulate missing key on next open", "missing"], ["Mismatched key on next open", "mismatch"],
    ["Simulate unreadable page on next open", "corrupt"], ["Conflict on next saved page", "conflict"],
    ["Concurrent refresh attempts", "concurrent"], ["Server unavailable", "server"], ["Pause sync", "pause"], ["Resume and reset", "resume"], ["Force successful refresh attempt", "refresh"],
    ["Reject next refresh", "reject"], ["Refresh timeout", "timeout"], ["Fail next sync", "offline"],
    ["Lose next write response", "drop"], ["Delay next write", "delay"], ["Fail next local save", "local"],
    ["Interrupt next migration", "migration"],
  ];
  return <View>
    <ActionButton variant="quiet" onPress={onClose}>Close journal testing</ActionButton>
    {showDiagnostics && <JournalDiagnosticPanel journal={journal} />}
    <View style={g.card}>
      <Text style={g.caption}>{journal.ready ? "Unlocked" : "Locked"} · {String(store?.documents["journal-vault"]?.value?.scheme ?? "No device vault")} · Last sync {store?.lastSync ?? "pending"}</Text>
      <Text style={g.caption}>{status} · {store?.pending.filter(p => p.key.startsWith("journal:")).length ?? 0} pending · {message}</Text>
      {buttons.map(([label, fault]) => <ActionButton key={fault} variant="quiet" onPress={() => {
        if (["reject", "refresh", "concurrent", "timeout"].includes(fault)) {
          simulateJournal(journal.account, "resume");
          simulateJournal(journal.account, "refresh");
        }
        simulateJournal(journal.account, fault);
        setMessage(label);
        if (["reject", "refresh", "concurrent", "timeout", "resume"].includes(fault)) void retry();
      }}>{label}</ActionButton>)}
      <ActionButton variant="quiet" onPress={() => requireTerms(true)}>Require updated Terms</ActionButton>
      <ActionButton variant="quiet" onPress={() => { void journal.lock(); }}>Remove saved key and lock</ActionButton>
    </View>
  </View>;
}
