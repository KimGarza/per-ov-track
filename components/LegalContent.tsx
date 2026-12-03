import { load as loadSyncStore } from '@/src/services/sync/engine';
import { View, Text, Share, Platform } from 'react-native';
import { router } from 'expo-router';
import { useAppTheme } from './ThemeProvider';
import { ActionButton } from './ActionButton';
import { useSync } from '@/src/providers/SyncProvider';
import { useAuth } from '@/src/providers/AuthProvider';
import { apiGet } from '@/src/services/api';
import { useState } from 'react';
export function LegalLinks() {
  const { styles: g } = useAppTheme();
  return (
    <View style={{ gap: 8 }}>
      <Text
        onPress={() => router.push('/privacy')}
        accessibilityRole="link"
        style={g.linkText}
      >
        Privacy policy
      </Text>
      <Text
        onPress={() => router.push('/terms')}
        accessibilityRole="link"
        style={g.linkText}
      >
        Terms of Use
      </Text>
    </View>
  );
}
export function LegalContent({ terms = false }: { terms?: boolean }) {
  const { styles: g } = useAppTheme();
  const owner = process.env.EXPO_PUBLIC_LEGAL_OWNER || 'Crimson Rhythm';
  const age = process.env.EXPO_PUBLIC_MINIMUM_AGE;
  return (
    <View style={{ gap: 14 }}>
      <Text accessibilityRole="header" style={g.heading}>
        {terms ? 'Terms of Use' : 'Privacy policy'}
      </Text>
      <Text style={g.caption}>
        Updated December 3, 2026 · {owner} · support@crimsonrhythm.app
      </Text>
      {age && (
        <Text style={g.body}>Intended for users aged {age} and older.</Text>
      )}
      {(terms
        ? [
            'Crimson Rhythm provides personal cycle tracking, journaling, and optional faith content. Predictions are estimates, not confirmed ovulation, a diagnosis, or reliable contraception. It is not a medical device and does not diagnose, treat, cure, or prevent a medical condition. Consult a qualified healthcare professional for medical advice.',
            'Your account is personal. Keep your credentials secure and use the app lawfully. You retain ownership of your entries; we process them to provide the service. Do not submit information about other people without permission.',
            'Free access lasts 72 hours from its original server-recorded start. Deleting and recreating an account with the same email does not restart it. Continued tracking requires an active subscription. Store checkout provides the localized price and billing period. Subscriptions renew automatically until canceled through the purchasing store; deleting your account or app does not cancel them. Refund requests follow the purchasing store’s process.',
            'Offline tracking requires prior online verification and a limited authorization that cannot exceed your verified access deadline. Internet is needed periodically and for purchases, account deletion, and bulk clearing. Changes saved only on a device may be lost if its storage is cleared or the app is uninstalled before syncing.',
            'Contact support@crimsonrhythm.app for assistance or privacy requests. These terms do not exclude rights or remedies that applicable law does not permit us to exclude.',
          ]
        : [
            'Information we process: email and authentication identifiers; your cycle dates, observations, optional cycle profile (including contraception, pregnancy, postpartum and breastfeeding answers), settings, journal and reflection entries; theme/avatar preferences; subscription status and purchase identifiers; support messages and reply address. Passwords and verification codes are handled by Amazon Cognito rather than stored in our application database.',
            'Purpose and providers: we use this information to authenticate your account, provide tracking, synchronize devices, verify paid access, prevent repeat free access, and respond to support. AWS provides authentication, database, infrastructure and support email delivery. Apple or Google processes store purchases; RevenueCat verifies subscription entitlements using your billing identifier. Cycle and journal content is not sent to RevenueCat.',
            'Local and cloud storage: downloaded records and pending edits remain on your device. On native devices the unified record store is encrypted with a device-held key. Browser storage is protected by browser/origin access controls, not equivalent device-key encryption. Online synchronization sends your changes to your account. Do not treat an entry as backed up until it is marked synced.',
            'Deletion and retention: account deletion removes application account records, synced health/journal data and database support messages. You may also clear cycle history separately. Support database records are automatically removed after 90 days. Delivered emails and infrastructure backups require separate retention/deletion handling; contact support for requests concerning these copies. A keyed email identifier and original free-access dates are retained to prevent restarting free access. This is pseudonymous information, not a raw email address, and contains no cycle or journal content.',
            'Your controls: review and edit your records; export your data; clear cycle history; delete your account; and contact support@crimsonrhythm.app to request access, correction, deletion, or information about processing. Subscription cancellation is managed separately in your purchasing store.',
            'Security and changes: we use authenticated access, encrypted transport and account-scoped storage. No service can guarantee absolute security. Material changes to these practices should be communicated before taking effect. This policy covers Crimson Rhythm; Apple, Google, and other providers also publish their own privacy notices.',
          ]
      ).map((p, i) => (
        <Text key={i} style={g.body}>
          {p}
        </Text>
      ))}
    </View>
  );
}
export function ExportData() {
  const { store } = useSync();
  const { session, profile } = useAuth();
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (busy) return; setBusy(true);
    try {
      setMessage('Preparing export…');
      let cloud: unknown = null;
      try {
        cloud = await apiGet('/users/me/export', { token: session?.idToken });
      } catch {
        /* Include device snapshot and explicitly identify incomplete cloud export. */
      }
      const device = profile?.sub ? await loadSyncStore(profile.sub) : store;
      const text = JSON.stringify(
        {
          format: 'crimson-rhythm-export-v1',
          exportedAt: new Date().toISOString(),
          cloudAvailable: cloud !== null,
          cloud,
          device,
        },
        null,
        2,
      );
      if (Platform.OS === 'web') {
        const url = URL.createObjectURL(
          new Blob([text], { type: 'application/json' }),
        );
        const a = document.createElement('a');
        a.href = url;
        a.download = 'crimson-rhythm-export.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else
        await Share.share({
          title: 'Crimson Rhythm data export',
          message: text,
        });
      setMessage(
        cloud
          ? 'Export prepared.'
          : 'Device export prepared. Cloud data could not be retrieved; reconnect for a complete export.',
      );
    } catch {
      setMessage('Could not prepare export. Please try again.');
    } finally { setBusy(false); }
  };
  return (
    <View style={{ gap: 8 }}>
      <ActionButton disabled={busy}
        onPress={() => {
          void run();
        }}
      >
        Export my data
      </ActionButton>
      <Text accessibilityLiveRegion="polite">{message}</Text>
    </View>
  );
}
