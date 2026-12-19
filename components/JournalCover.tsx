import { setStringAsync } from "expo-clipboard";
import { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Text } from "./Themed";
import { ActionButton } from "./ActionButton";
import { useAppTheme } from "./ThemeProvider";
import type { useEncryptedJournal } from "@/hooks/useEncryptedJournal";
import { newRecovery } from "@/src/services/journalCrypto";
import { simulateJournal, type JournalFault } from "@/src/services/sync/engine";
import { useAuth } from "@/src/providers/AuthProvider";
import { useSync } from "@/src/providers/SyncProvider";

type Journal = ReturnType<typeof useEncryptedJournal>;

export function JournalCover({ journal, onClose }: { journal: Journal; onClose: () => void }) {
  const { styles: g, theme } = useAppTheme();
  const [secret, setSecret] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [code, setCode] = useState("");
  const [recover, setRecover] = useState(false);
  const [copied, setCopied] = useState(false);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { panel } = journal;
  const setup = panel === "create" || panel === "change" || recover;
  const failed = journal.keyError || journal.migrationError;

  const field = (label: string, value: string, change: (input: string) => void) => <View>
    <Text style={g.label}>{label}</Text>
    <TextInput accessibilityLabel={label} editable={!busy} secureTextEntry={!show} value={value}
      onChangeText={change} style={g.input} autoCapitalize="none" autoCorrect={false} />
  </View>;

  async function submit() {
    if (busy) return;
    setError("");
    if (setup && password.length < 12) return setError("Use at least 12 characters.");
    if (setup && password !== confirmation) return setError("The passwords don’t match.");
    setBusy(true);
    try {
      if (setup && !code) {
        setCopied(false);
        setCode(await newRecovery());
        setShow(false);
        return;
      }
      await journal.submit(secret, password, code, recover);
    } catch {
      setError(setup ? "Couldn’t finish setup. Check your credentials and connection. Reload if another device made changes."
        : "Couldn’t unlock this journal. Check your password or recovery code.");
    } finally { setBusy(false); }
  }

  return <SafeAreaView style={[g.screen, { backgroundColor: theme.colors.background }]}>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: "center", padding: 20 }}>
        <View style={{ alignSelf: "center", width: "100%", maxWidth: 420, padding: 16, borderRadius: 12,
          borderLeftWidth: 12, borderLeftColor: "#351e31", backgroundColor: "#64384a", minHeight: 410, justifyContent: "center" }}>
          <Text accessibilityRole="header" style={[g.heading, { color: "#fff2df", textAlign: "center", marginBottom: 24 }]}>My Little Journal</Text>
          <View style={[g.card, g.stack]}>
            {failed ? <>
              <Text style={g.caption}>Couldn’t finish loading your journal. Your saved pages are preserved.</Text>
              <ActionButton onPress={() => { void journal.retry(); }}>Retry</ActionButton>
            </> : panel === "loading" ? <Text style={g.caption}>Preparing your journal…</Text> : <>
              {code ? <>
                <Text style={g.label}>Save your new recovery code</Text>
                <Text selectable style={g.body}>{code}</Text>
                <ActionButton variant="quiet" onPress={() => {
                  void setStringAsync(code).then(success => {
                    if (!success) throw Error("Clipboard unavailable");
                    setCopied(true);
                  }).catch(() => setError("Select the code and copy it manually."));
                }}>{copied ? "Copied" : "Copy recovery code"}</ActionButton>
                <Text style={g.caption}>Keep it somewhere private. If you lose both your password and code and have no unlocked device, we can’t recover your journal.</Text>
                {panel !== "create" && <Text style={g.caption}>This replaces your previous password and recovery code after verification.</Text>}
                <ActionButton variant="quiet" disabled={busy} onPress={() => setCode("")}>Back</ActionButton>
              </> : <>
                {panel !== "create" && field(panel === "legacy" ? "Previous recovery code" : recover ? "Recovery code" : "Journal password", secret, setSecret)}
                {setup && <>
                  {field(panel === "create" ? "Create journal password" : "New journal password", password, setPassword)}
                  {field("Confirm password", confirmation, setConfirmation)}
                  <Text style={g.caption}>Use at least 12 characters. This password protects your journal separately from your account.</Text>
                </>}
                <Pressable onPress={() => setShow(!show)}><Text style={g.linkText}>{show ? "Hide" : "Show"} input</Text></Pressable>
              </>}
              <ActionButton disabled={busy || (panel !== "create" && !secret)} onPress={() => { void submit(); }}>
                {busy ? "Please wait…" : code ? "I saved my code and understand" : setup ? "Continue" : panel === "legacy" ? "Recover older pages" : "Unlock journal"}
              </ActionButton>
              {panel === "unlock" && !code && <ActionButton variant="quiet" disabled={busy}
                onPress={() => { setSecret(""); setError(""); setRecover(!recover); }}>{recover ? "Use password" : "Use recovery code"}</ActionButton>}
              {!!error && <>
                <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>
                <ActionButton variant="quiet" onPress={() => { void journal.retry(); }}>Reload journal</ActionButton>
              </>}
            </>}
          </View>
        </View>
        <ActionButton variant="quiet" disabled={busy} onPress={onClose}>Close</ActionButton>
        {__DEV__ && <JournalTesting journal={journal} />}
      </ScrollView>
    </KeyboardAvoidingView>
  </SafeAreaView>;
}

export function JournalTesting({ journal }: { journal: Journal }) {
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState("");
  const { store, retry, status } = useSync();
  const { requireTerms } = useAuth();
  const { styles: g } = useAppTheme();
  if (!__DEV__) return null;
  const buttons: [string, JournalFault | "resume"][] = [
    ["Simulate missing key on next open", "missing"], ["Mismatched key on next open", "mismatch"],
    ["Simulate unreadable page on next open", "corrupt"], ["Conflict on next saved page", "conflict"],
    ["Concurrent refresh attempts", "concurrent"], ["Server unavailable", "server"], ["Pause sync", "pause"], ["Resume and reset", "resume"], ["Force successful refresh attempt", "refresh"],
    ["Reject next refresh", "reject"], ["Refresh timeout", "timeout"], ["Fail next sync", "offline"],
    ["Lose next write response", "drop"], ["Delay next write", "delay"], ["Fail next draft save", "local"],
    ["Interrupt next migration", "migration"],
  ];
  return <View>
    <ActionButton variant="quiet" onPress={() => setOpen(!open)}>Journal testing</ActionButton>
    {open && <View style={g.card}>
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
    </View>}
  </View>;
}
