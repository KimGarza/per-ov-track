import { useEffect, useState } from "react";
import { BackHandler, ScrollView, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { useEncryptedJournal } from "@/hooks/useEncryptedJournal";
import { normalizeRecoveryCode, prepareJournal } from "@/src/services/journalCrypto";
import { ActionButton } from "./ActionButton";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

export function JournalAccess({ account, journal, onClose }: {
  account: string;
  journal: ReturnType<typeof useEncryptedJournal>;
  onClose: () => void;
}) {
  const { styles: g } = useAppTheme();
  const [setup, setSetup] = useState<Awaited<ReturnType<typeof prepareJournal>>>();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (action: () => Promise<void>, failure: string) => {
    setBusy(true);
    setError("");
    try { await action(); } catch { setError(failure); }
    finally { setBusy(false); }
  };
  useEffect(() => {
    const back = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!busy) onClose();
      return true;
    });
    return () => back.remove();
  }, [busy, onClose]);
  const booting = !journal.loaded || (!!journal.vault && !journal.localKeyChecked);
  return <SafeAreaView style={g.screen}>
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={g.content}>
      <View style={[g.card, g.stack]}>
        <Text accessibilityRole="header" style={g.heading}>My Little Journal</Text>
        {booting ? <Text style={g.body}>Checking your journal…</Text> : journal.key ? <>
          <Text style={g.body}>{journal.migrationError
            ? "Your saved pages are still intact. Connect to finish protecting them."
            : "Protecting your journal pages…"}</Text>
          {journal.migrationError && <ActionButton disabled={busy} onPress={() => {
            void run(async () => { await journal.retryMigration(); }, "Could not finish protecting your journal.");
          }}>Resume journal setup</ActionButton>}
        </> : setup ? <>
          <Text style={g.body}>Save this recovery code somewhere you control, then enter it below to confirm. It opens your journal on a new device.</Text>
          <Text selectable style={g.label}>{setup.code}</Text>
          <Text style={g.caption}>If you lose the code and every device that can open the journal, support cannot recover your pages.</Text>
          <TextInput accessibilityLabel="Confirm journal recovery code" value={code} onChangeText={setCode}
            style={g.input} autoCapitalize="none" autoCorrect={false} spellCheck={false} maxLength={100} />
          <ActionButton disabled={busy || normalizeRecoveryCode(code) !== normalizeRecoveryCode(setup.code)}
            onPress={() => { void run(async () => {
              await journal.activate(setup);
              setSetup(undefined);
              setCode("");
            }, "Could not set up the journal. Keep your code and try again while online."); }}>Save code and set up</ActionButton>
        </> : journal.vault ? <>
          <Text style={g.body}>Enter your recovery code to unlock this journal.</Text>
          <TextInput accessibilityLabel="Journal recovery code" secureTextEntry value={code} onChangeText={setCode}
            style={g.input} autoCapitalize="none" autoCorrect={false} spellCheck={false} maxLength={100} />
          <ActionButton disabled={busy || !code.trim()} onPress={() => {
            void run(async () => { await journal.unlock(code); setCode(""); }, "That recovery code could not unlock your journal.");
          }}>Unlock journal</ActionButton>
        </> : <>
          <Text style={g.body}>Set up a recovery code to keep your journal readable on your devices.</Text>
          <ActionButton disabled={busy} onPress={() => {
            void run(async () => setSetup(await prepareJournal(account)), "This device could not create a journal key.");
          }}>Set up private journal</ActionButton>
        </>}
        {!!error && <Text accessibilityRole="alert" style={g.errorText}>{error}</Text>}
        <ActionButton variant="quiet" disabled={busy} onPress={onClose}>Close journal</ActionButton>
      </View>
    </ScrollView>
  </SafeAreaView>;
}
