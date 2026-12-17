import { router } from "expo-router";
import { Linking, Text, View } from "react-native";
import documents from "@/server/api/privacy-notices.json";
import { useAppTheme } from "./ThemeProvider";

export function HealthPrivacyLink() {
  const { styles: g } = useAppTheme();
  return <Text accessibilityRole="link" style={g.linkText} onPress={() => router.push("/consumer-health-privacy")}>Consumer Health Data Privacy Policy</Text>;
}

export function PrivacyNotice({ health = false }: { health?: boolean }) {
  const { styles: g } = useAppTheme();
  const published = health ? documents.health : documents.privacy;
  return (
    <View style={{ gap: 14 }}>
      <Text accessibilityRole="header" style={g.heading}>{health ? "Consumer Health Data Privacy Policy" : "Privacy Policy"}</Text>
      <Text style={g.caption}>Effective {published.effectiveDate} · {published.operator}, operating Crimson Rhythm</Text>
      <Text accessibilityRole="link" style={g.linkText} onPress={() => void Linking.openURL("mailto:" + published.contact)}>{published.contact}</Text>
      {published.sections.map(([heading, copy]) => (
        <View key={heading} style={{ gap: 6 }}>
          <Text accessibilityRole="header" style={g.label}>{heading}</Text>
          <Text style={g.body}>{copy}</Text>
        </View>
      ))}
      {!health && <HealthPrivacyLink />}
    </View>
  );
}
