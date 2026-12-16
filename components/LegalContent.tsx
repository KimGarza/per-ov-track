import { Pressable, View, Text } from "react-native";
import { router } from "expo-router";
import { usePublishedTerms, type TermsDocument } from "@/src/services/publishedTerms";
import { useAppTheme } from "./ThemeProvider";
import { PrivacyNotice } from "./PrivacyNotices";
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
  if (!terms) return <PrivacyNotice />;
  return (
    <View style={{ gap: 14 }}>
      <Text accessibilityRole="header" style={g.heading}>
        Terms of Use
      </Text>
      <Text style={g.caption}>
        Updated December 3, 2026 · {owner} · support@crimsonrhythm.app
      </Text>
      {age && (
        <Text style={g.body}>Intended for users aged {age} and older.</Text>
      )}
      {[
            "Crimson Rhythm provides personal cycle tracking, journaling, and optional faith content. Predictions are estimates, not confirmed ovulation, a diagnosis, or reliable contraception. It is not a medical device and does not diagnose, treat, cure, or prevent a medical condition. Consult a qualified healthcare professional for medical advice.",
            "Your account is personal. Keep your credentials secure and use the app lawfully. You retain ownership of your entries; we process them to provide the service. Do not submit information about other people without permission.",
            "Free access lasts 72 hours from its original server-recorded start. Deleting and recreating an account with the same email does not restart it. Continued tracking requires an active subscription. Store checkout provides the localized price and billing period. Subscriptions renew automatically until canceled through the purchasing store; deleting your account or app does not cancel them. Refund requests follow the purchasing store’s process.",
            "Offline tracking requires prior online verification and a limited authorization that cannot exceed your verified access deadline. Internet is needed periodically and for purchases, account deletion, and bulk clearing. Changes saved only on a device may be lost if its storage is cleared or the app is uninstalled before syncing.",
            "Contact support@crimsonrhythm.app for assistance or privacy requests. These terms do not exclude rights or remedies that applicable law does not permit us to exclude.",
          ].map((p, i) => (
        <Text key={i} style={g.body}>
          {p}
        </Text>
      ))}
    </View>
  );
}
