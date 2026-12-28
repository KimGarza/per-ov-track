import { useState } from "react";
import { Redirect } from "expo-router";
import { ScrollView, View } from "react-native";
import { AuthField } from "@/components/AuthFields";
import { ActionButton } from "@/components/ActionButton";
import { Text } from "@/components/Themed";
import { useAppTheme } from "@/components/ThemeProvider";
import { useAuth } from "@/src/providers/AuthProvider";

export default function PreferredNameScreen() {
  const { session, savePreferredName } = useAuth();
  const { theme, styles: g } = useAppTheme();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  if (!session?.namePromptPending) return <Redirect href="/" />;

  const save = (value: string) => {
    if (busy || value.length > 80) return;
    setBusy(true);
    setError(false);
    void savePreferredName(value).catch(() => setError(true)).finally(() => setBusy(false));
  };

  return <ScrollView style={g.screen} contentContainerStyle={g.authPage}>
    <View style={[g.authContainer, g.card, g.authCard, { backgroundColor: theme.colors.surface }]}>
      <Text accessibilityRole="header" style={g.heading}>{"What’s your name? <3"}</Text>
      <AuthField label="Preferred name" value={name} onChange={setName} disabled={busy}
        onSubmit={() => { if (name.trim()) save(name); }} />
      <Text style={g.caption}>A first name, full name, or nickname is fine.</Text>
      {name.length > 80 && <Text style={g.errorText}>Use up to 80 characters.</Text>}
      {error && <Text accessibilityRole="alert" style={g.errorText}>Couldn’t save your choice. Try again.</Text>}
      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "flex-end", gap: theme.spacing.sm }}>
        <ActionButton variant="quiet" disabled={busy} onPress={() => save("")}>Skip for now</ActionButton>
        <ActionButton variant="primary" disabled={busy || !name.trim() || name.length > 80}
          onPress={() => save(name)}>Continue</ActionButton>
      </View>
    </View>
  </ScrollView>;
}
