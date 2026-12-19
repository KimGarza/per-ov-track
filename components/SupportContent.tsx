import { ThemedInput } from "./ThemedInput";
import { userError } from "@/src/services/diagnostics";
import { randomUUID } from "expo-crypto";
import { ApiError, apiPost } from "@/src/services/api";

import { useRecordDraft } from "@/hooks/useRecordDraft";
import { refreshSession } from "@/src/services/auth";
import { discardDraft } from "@/src/services/sync/engine";
import { useState } from "react";
import { View } from "react-native";
import { Text } from "./Themed";
import { ActionButton } from "./ActionButton";
import { Dropdown } from "./Dropdown";
import { useAuth } from "@/src/providers/AuthProvider";
import { useAppTheme } from "./ThemeProvider";
export function SupportContent({ onClose }: { onClose: () => void }) {
  const { session, profile } = useAuth();
  const { theme, styles: g } = useAppTheme();
  const [initialOperation] = useState(randomUUID);
  const draft = useRecordDraft(
    "support",
    { category: "Feedback", message: "", operationId: initialOperation, name: profile?.preferredName ?? "" },
    !!profile?.sub,
  );
  const supportCategory = draft.value.category,
    supportMessage = draft.value.message;
  const setSupportCategory = (category: string) =>
    draft.setValue((p) => ({ ...p, category, operationId: randomUUID() }));
  const setSupportMessage = (message: string) =>
    draft.setValue((p) => ({ ...p, message, operationId: randomUUID() }));
  const [supportSent, setSupportSent] = useState(false);
  const [resetError, setResetError] = useState("");
  const [busy, setBusy] = useState(false);
  const categories = [
    "Feedback",
    "Technical issue",
    "Account issue",
    "Billing",
    "Other",
  ];
  const send = async () => {
    if (!session || !supportMessage.trim() || busy || !draft.ready) return;
    const sent = draft.value;
    setBusy(true);
    setResetError("");
    try {
      const current = await refreshSession(session);
      if (!current)
        throw new Error(
          "Sign in again to send your message. Your draft is preserved.",
        );
      await apiPost(
        "/support/messages",
        {
          name: sent.name,
          category: supportCategory,
          message: supportMessage.trim(),
          operationId: sent.operationId,
        },
        { token: current.idToken },
      );
      if (profile?.sub)
        await discardDraft(profile.sub, "support", sent).catch(() => {});
      setSupportSent(true);
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        const minutes = Math.max(1, Math.ceil((error.retryAfterSeconds ?? 60) / 60));
        const hours = Math.floor(minutes / 60);
        const remainder = minutes % 60;
        const wait = hours ? `${hours} hr${remainder ? ` ${remainder} min` : ""}` : `${minutes} min`;
        setResetError(`You can send up to 3 tickets per 24 hours. Try again in ${wait}. Your draft is saved.`);
      } else {
        setResetError(userError(error, "Could not send your message. Your draft is still here; please try again."));
      }
    } finally {
      setBusy(false);
    }
  };
  return supportSent ? (
    <View style={{ gap: 14, alignItems: "center", paddingVertical: 32 }}>
      <Text style={[g.sectionHeading, { textAlign: "center" }]}>
        Thank you ♡
      </Text>
      <Text style={[g.body, { textAlign: "center" }]}>
        Thanks for reaching out! We aim to get back to you within 24–72 hours.
      </Text>
      <ActionButton variant="primary" onPress={onClose}>
        Done
      </ActionButton>
    </View>
  ) : (
    <View style={{ gap: 14 }}>
      <Text style={g.sectionHeading}>How can we help?</Text>
      <Text style={g.caption}>
        Choose a topic and tell us what&apos;s on your mind.
      </Text>
      <View style={{ gap: 6 }}>
        <Text style={g.label}>Name (optional)</Text>
        <ThemedInput accessibilityLabel="Name (optional)" placeholder="Your name"
        placeholderTextColor={theme.colors.placeholder}
        style={[g.input, { backgroundColor: theme.colors.surface }]} maxLength={80} editable={!busy && draft.ready} value={draft.value.name ?? ""}
        onChangeText={name => draft.setValue(p => ({ ...p, name, operationId: randomUUID() }))} />
      </View>
      <Dropdown
        label="Support topic"
        value={supportCategory}
        options={categories.map((category) => ({ value: category, label: category }))}
        onChange={setSupportCategory}
        disabled={busy || !draft.ready}
      />
      <ThemedInput
        multiline
        editable={!busy && draft.ready}
        accessibilityLabel="Support message"
        placeholder="Write your message…"
        placeholderTextColor={theme.colors.placeholder}
        maxLength={4000}
        value={supportMessage}
        onChangeText={(value) => {
          setSupportMessage(value);
        }}
        style={{
          minHeight: 150,
          textAlignVertical: "top",
          borderWidth: 1,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.sm,
          backgroundColor: theme.colors.surface,
          color: theme.colors.text,
          padding: 14,
        }}
      />
      <Text style={g.caption}>Sent privately to support@crimsonrhythm.app</Text>
      <ActionButton
        variant="primary"
        disabled={busy || !draft.ready || !session || !supportMessage.trim()}
        onPress={() => {
          void send();
        }}
      >
        {busy ? "Sending…" : "Send message"}
      </ActionButton>
      {!!draft.error && (
        <Text accessibilityRole="alert" style={g.errorText}>
          {draft.error}
        </Text>
      )}
      {!!resetError && (
        <Text
          accessibilityRole="alert"
          style={g.errorText}
        >
          {resetError}
        </Text>
      )}
    </View>
  );
}
