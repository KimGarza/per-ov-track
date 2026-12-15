import { Pressable, View, Text } from "react-native";
import { router } from "expo-router";
import { usePublishedTerms, type TermsDocument } from "@/src/services/publishedTerms";
import { useAppTheme } from "./ThemeProvider";
export function LegalLinks() {
  const { styles: g } = useAppTheme();
  return (
    <View style={{ gap: 8 }}>
      <Text
        onPress={() => router.push("/privacy")}
        accessibilityRole="link"
        style={g.linkText}
      >
        Privacy policy
      </Text>
      <Text
        onPress={() => router.push("/terms")}
        accessibilityRole="link"
        style={g.linkText}
      >
        Terms of Use
      </Text>
    </View>
  );
}
function TermsContent({ document }: { document?: TermsDocument }) {
  const { styles: g } = useAppTheme();
  const published = usePublishedTerms(!document);
  const current = document ?? published.document;
  if (!current) return published.error ? (
    <Pressable accessibilityRole="button" onPress={published.retry}>
      <Text style={g.linkText}>Could not load the current terms. Retry</Text>
    </Pressable>
  ) : <Text style={g.body}>Loading Terms of Service…</Text>;
  return (
    <View style={{ gap: 14 }}>
      <Text accessibilityRole="header" style={g.heading}>Terms of Service</Text>
      <Text style={g.caption}>Effective {current.effectiveDate} · Kim Garza · support@crimsonrhythm.app</Text>
      {current.sections.map(([heading, body]) => (
        <View key={heading} style={{ gap: 6 }}>
          <Text accessibilityRole="header" style={g.label}>{heading}</Text>
          <Text style={g.body}>{body}</Text>
        </View>
      ))}
    </View>
  );
}

export function LegalContent({ terms = false, termsDocument }: { terms?: boolean; termsDocument?: TermsDocument }) {
  const { styles: g } = useAppTheme();
  const owner = process.env.EXPO_PUBLIC_LEGAL_OWNER || "Crimson Rhythm";
  const age = process.env.EXPO_PUBLIC_MINIMUM_AGE;
  if (terms) return <TermsContent document={termsDocument} />;
  return (
    <View style={{ gap: 14 }}>
      <Text accessibilityRole="header" style={g.heading}>
        Privacy policy
      </Text>
      <Text style={g.caption}>
        Updated December 3, 2026 · {owner} · support@crimsonrhythm.app
      </Text>
      {age && (
        <Text style={g.body}>Intended for users aged {age} and older.</Text>
      )}
      {[
        "Information we process: email and authentication identifiers; your cycle dates, observations, optional cycle profile (including contraception, pregnancy, postpartum and breastfeeding answers), settings, journal and reflection entries; theme/avatar preferences; subscription status and purchase identifiers; support messages and reply address. Passwords and verification codes are handled by Amazon Cognito rather than stored in our application database.",
        "Purpose and providers: we use this information to authenticate your account, provide tracking, synchronize devices, verify paid access, prevent repeat free access, and respond to support. AWS provides authentication, database, infrastructure and support email delivery. Apple or Google processes store purchases; RevenueCat verifies subscription entitlements using your billing identifier. Cycle and journal content is not sent to RevenueCat.",
        "Local and cloud storage: downloaded records and pending edits remain on your device. On native devices the unified record store is encrypted with a device-held key. Browser storage is protected by browser/origin access controls, not equivalent device-key encryption. Online synchronization sends your changes to your account. Do not treat an entry as backed up until it is marked synced.",
        "Deletion and retention: account deletion removes application account records, synced health/journal data and database support messages. You may also clear cycle history separately. Support database records are automatically removed after 90 days. Delivered emails and infrastructure backups require separate retention/deletion handling; contact support for requests concerning these copies. A keyed email identifier and original free-access dates are retained to prevent restarting free access. This is pseudonymous information, not a raw email address, and contains no cycle or journal content.",
        "Your controls: review and edit your records; clear cycle history; delete your account; and contact support@crimsonrhythm.app to request access, correction, deletion, or information about processing. Subscription cancellation is managed separately in your purchasing store.",
        "Security and changes: we use authenticated access, encrypted transport and account-scoped storage. No service can guarantee absolute security. Material changes to these practices should be communicated before taking effect. This policy covers Crimson Rhythm; Apple, Google, and other providers also publish their own privacy notices.",
      ].map((p, i) => (
        <Text key={i} style={g.body}>
          {p}
        </Text>
      ))}
    </View>
  );
}
