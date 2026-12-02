import { useState } from 'react';
import { Pressable, TextInput, View } from 'react-native';
import { Text } from './Themed';
import { ActionButton } from './ActionButton';
import { useAuth } from '@/src/providers/AuthProvider';
import { useAppTheme } from './ThemeProvider';
export function SupportContent({ onClose }: { onClose: () => void }) {
  const { session } = useAuth();
  const { theme, styles: g } = useAppTheme();
  const [supportCategory, setSupportCategory] = useState('Feedback');
  const [topicsOpen, setTopicsOpen] = useState(false);
  const [supportMessage, setSupportMessage] = useState('');
  const [supportSent, setSupportSent] = useState(false);
  const [resetError, setResetError] = useState('');
  const [busy, setBusy] = useState(false);

    const categories = ['Feedback', 'Technical issue', 'Account issue', 'Billing', 'Other'];
    const send = async () => {
      if (!session || !supportMessage.trim() || busy) return;
      setBusy(true); setResetError('');
      try {
        const base = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '');
        if (!base) throw new Error('Support is unavailable right now.');
        const response = await fetch(`${base}/support/messages`, { method: 'POST', headers: { Authorization: `Bearer ${session.idToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ category: supportCategory, message: supportMessage.trim() }) });
        if (!response.ok) throw new Error('Could not send your message. Please try again.');
        setSupportSent(true); setSupportMessage('');
      } catch (error) { setResetError(error instanceof Error ? error.message : 'Could not send message'); }
      finally { setBusy(false); }
    };
    return supportSent ? <View style={{ gap: 14, alignItems: 'center', paddingVertical: 32 }}>
      <Text style={[g.sectionHeading, { textAlign: 'center' }]}>Thank you ♡</Text>
      <Text style={[g.body, { textAlign: 'center' }]}>Your message has been sent. Our support team will review it.</Text>
      <ActionButton variant="primary" onPress={onClose}>Done</ActionButton>
    </View> : <View style={{ gap: 14 }}>
      <Text style={g.sectionHeading}>How can we help?</Text>
      <Text style={g.caption}>Choose a topic and tell us what&apos;s on your mind.</Text>
      <View style={{ borderWidth: 1, borderColor: theme.colors.border, borderRadius: 12, backgroundColor: theme.colors.surface, overflow: 'hidden' }}>
        <Pressable accessibilityRole="combobox" accessibilityLabel="Support topic" accessibilityValue={{ text: supportCategory }} accessibilityState={{ expanded: topicsOpen }} onPress={() => setTopicsOpen(value => !value)} style={{ minHeight: 48, padding: 14, flexDirection: 'row', justifyContent: 'space-between', gap: 8 }}>
          <Text style={g.body}>{supportCategory}</Text><Text style={g.body}>{topicsOpen ? '▴' : '▾'}</Text>
        </Pressable>
        {topicsOpen && <View accessibilityRole="list" style={{ borderTopWidth: 1, borderColor: theme.colors.border }}>
          {categories.map(category => <Pressable key={category} accessibilityRole="button" accessibilityState={{ selected: supportCategory === category }} onPress={() => { setSupportCategory(category); setTopicsOpen(false); }} style={{ minHeight: 44, padding: 12, backgroundColor: supportCategory === category ? theme.colors.roseWash : theme.colors.surface }}><Text style={g.body}>{category}</Text></Pressable>)}
        </View>}
      </View>
      <TextInput multiline accessibilityLabel="Support message" placeholder="Write your message…" placeholderTextColor={theme.colors.placeholder} maxLength={4000} value={supportMessage} onFocus={() => setTopicsOpen(false)} onChangeText={setSupportMessage} style={{ minHeight: 150, textAlignVertical: 'top', borderWidth: 1, borderColor: theme.colors.border, borderRadius: 12, backgroundColor: theme.colors.surface, color: theme.colors.text, padding: 14 }} />
      <Text style={g.caption}>Sent privately to support@crimsonrhythm.app</Text>
      <ActionButton variant="primary" disabled={busy || !session || !supportMessage.trim()} onPress={() => { void send(); }}>{busy ? 'Sending…' : 'Send message'}</ActionButton>
      {!!resetError && <Text accessibilityRole="alert" style={{ color: theme.colors.todayPeriod }}>{resetError}</Text>}
    </View>;

}
