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
  return terms ? <TermsContent document={termsDocument} /> : <PrivacyNotice />;
}
