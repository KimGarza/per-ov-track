import { userError } from "@/src/services/diagnostics";
import { randomUUID } from "expo-crypto";
import { apiPost } from "@/src/services/api";

import { useRecordDraft } from "@/hooks/useRecordDraft";
import { refreshSession } from "@/src/services/auth";
import { discardDraft } from "@/src/services/sync/engine";
import { useState } from "react";
import { Pressable, TextInput, View } from "react-native";
import { Text } from "./Themed";
import { ActionButton } from "./ActionButton";
import { useAuth } from "@/src/providers/AuthProvider";
import { useAppTheme } from "./ThemeProvider";
export function SupportContent({ onClose }: { onClose: () => void }) {
  const { session, profile } = useAuth();
  const { theme, styles: g } = useAppTheme();
  const [initialOperation] = useState(randomUUID);
  const draft = useRecordDraft(
    "support",
    { category: "Feedback", message: "", operationId: initialOperation },
    !!profile?.sub,
  );
  const supportCategory = draft.value.category,
    supportMessage = draft.value.message;
  const setSupportCategory = (category: string) =>
    draft.setValue((p) => ({ ...p, category, operationId: randomUUID() }));
  const setSupportMessage = (message: string) =>
    draft.setValue((p) => ({ ...p, message, operationId: randomUUID() }));
  const [topicsOpen, setTopicsOpen] = useState(false);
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
      setResetError(
        userError(
          error,
          "Could not send your message. Your draft is still here; please try again.",
        ),
      );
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
        Your message has been received. Email delivery to support may take a few
        minutes.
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
      <View
        style={{
          borderWidth: 1,
          borderColor: theme.colors.border,
          borderRadius: 12,
          backgroundColor: theme.colors.surface,
          overflow: "hidden",
        }}
      >
        <Pressable
          disabled={busy}
          accessibilityRole="combobox"
          accessibilityLabel="Support topic"
          accessibilityValue={{ text: supportCategory }}
          accessibilityState={{ expanded: topicsOpen }}
          onPress={() => setTopicsOpen((value) => !value)}
          style={{
            minHeight: 48,
            padding: 14,
            flexDirection: "row",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <Text style={g.body}>{supportCategory}</Text>
          <Text style={g.body}>{topicsOpen ? "▴" : "▾"}</Text>
        </Pressable>
        {topicsOpen && (
          <View
            accessibilityRole="list"
            style={{ borderTopWidth: 1, borderColor: theme.colors.border }}
          >
            {categories.map((category) => (
              <Pressable
                key={category}
                accessibilityRole="button"
                accessibilityState={{ selected: supportCategory === category }}
                onPress={() => {
                  setSupportCategory(category);
                  setTopicsOpen(false);
                }}
                style={{
                  minHeight: 44,
                  padding: 12,
                  backgroundColor:
                    supportCategory === category
                      ? theme.colors.roseWash
                      : theme.colors.surface,
                }}
              >
                <Text style={g.body}>{category}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>
      <TextInput
        multiline
        editable={!busy && draft.ready}
        accessibilityLabel="Support message"
        placeholder="Write your message…"
        placeholderTextColor={theme.colors.placeholder}
        maxLength={4000}
        value={supportMessage}
        onFocus={() => setTopicsOpen(false)}
        onChangeText={(value) => {
          setSupportMessage(value);
        }}
        style={{
          minHeight: 150,
          textAlignVertical: "top",
          borderWidth: 1,
          borderColor: theme.colors.border,
          borderRadius: 12,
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
          style={{ color: theme.colors.todayPeriod }}
        >
          {resetError}
        </Text>
      )}
    </View>
  );
}
