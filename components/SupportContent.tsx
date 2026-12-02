import { randomUUID } from 'expo-crypto';
import { apiPost } from '@/src/services/api';

import AsyncStorage from '@react-native-async-storage/async-storage';
import { useState, useRef, useEffect } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Text } from './Themed';
import { ActionButton } from './ActionButton';
import { useAuth } from '@/src/providers/AuthProvider';
import { useAppTheme } from './ThemeProvider';
export function SupportContent({ onClose }: { onClose: () => void }) {
  const { session, profile } = useAuth();
  const { theme, styles: g } = useAppTheme();
  const [supportCategory, setSupportCategory] = useState('Feedback');
  const [topicsOpen, setTopicsOpen] = useState(false);
  const [supportMessage, setSupportMessage] = useState('');
  const [supportSent, setSupportSent] = useState(false);
  const [resetError, setResetError] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef(randomUUID());
  const draftKey = profile?.sub ? 'crimson.support-draft.' + profile.sub : null;
  useEffect(() => {
    if (draftKey)
      void AsyncStorage.getItem(draftKey)
        .then((raw) => {
          if (raw) {
            const d = JSON.parse(raw);
            setSupportMessage(d.message);
            setSupportCategory(d.category);
            operation.current = d.operationId;
          }
        })
        .catch(() => {});
  }, [draftKey]);
  useEffect(() => {
    if (draftKey && supportMessage)
      void AsyncStorage.setItem(
        draftKey,
        JSON.stringify({
          message: supportMessage,
          category: supportCategory,
          operationId: operation.current,
        }),
      ).catch(() => {});
  }, [draftKey, supportMessage, supportCategory]);

  const categories = [
    'Feedback',
    'Technical issue',
    'Account issue',
    'Billing',
    'Other',
  ];
  const send = async () => {
    if (!session || !supportMessage.trim() || busy) return;
    setBusy(true);
    setResetError('');
    try {
      await apiPost(
        '/support/messages',
        {
          category: supportCategory,
          message: supportMessage.trim(),
          operationId: operation.current,
        },
        { token: session.idToken },
      );
      if (draftKey) await AsyncStorage.removeItem(draftKey);
      setSupportSent(true);
      setSupportMessage('');
    } catch (error) {
      setResetError(
        error instanceof Error ? error.message : 'Could not send message',
      );
    } finally {
      setBusy(false);
    }
  };
  return supportSent ? (
    <View style={{ gap: 14, alignItems: 'center', paddingVertical: 32 }}>
      <Text style={[g.sectionHeading, { textAlign: 'center' }]}>
        Thank you ♡
      </Text>
      <Text style={[g.body, { textAlign: 'center' }]}>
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
          overflow: 'hidden',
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
            flexDirection: 'row',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <Text style={g.body}>{supportCategory}</Text>
          <Text style={g.body}>{topicsOpen ? '▴' : '▾'}</Text>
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
                  operation.current = randomUUID();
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
        editable={!busy}
        accessibilityLabel="Support message"
        placeholder="Write your message…"
        placeholderTextColor={theme.colors.placeholder}
        maxLength={4000}
        value={supportMessage}
        onFocus={() => setTopicsOpen(false)}
        onChangeText={(value) => {
          operation.current = randomUUID();
          setSupportMessage(value);
        }}
        style={{
          minHeight: 150,
          textAlignVertical: 'top',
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
        disabled={busy || !session || !supportMessage.trim()}
        onPress={() => {
          void send();
        }}
      >
        {busy ? 'Sending…' : 'Send message'}
      </ActionButton>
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
