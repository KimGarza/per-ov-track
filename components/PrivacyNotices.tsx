import { useEffect, useState } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { apiGet } from "@/src/services/api";
import { router } from "expo-router";
import { Linking, Text, View } from "react-native";
import documents from "@/server/api/privacy-notices.json";
import { useAppTheme } from "./ThemeProvider";

export function HealthPrivacyLink({ onPress }: { onPress?: () => void } = {}) {
  const { styles: g } = useAppTheme();
  return <Text accessibilityRole="link" style={g.linkText} onPress={onPress ?? (() => router.push("/consumer-health-privacy"))}>Consumer Health Data Privacy Policy</Text>;
}

type PrivacyDocument = typeof documents.privacy;
const isDocument = (value: Partial<PrivacyDocument> | null): value is PrivacyDocument =>
  !!value && typeof value.version === "string" && typeof value.effectiveDate === "string" &&
  typeof value.operator === "string" && value.contact === "support@crimsonrhythm.app" &&
  Array.isArray(value.sections) && value.sections.length > 0 &&
  value.sections.every(section => Array.isArray(section) && section.length === 2 && section.every(item => typeof item === "string"));

export function PrivacyNotice({ health = false, onReadHealth }: { health?: boolean; onReadHealth?: () => void }) {
  const { styles: g } = useAppTheme();
  const type = health ? "consumer_health" : "privacy";
  const [saved, setSaved] = useState<{ type: string; document: PrivacyDocument }>();
  const published = saved?.type === type ? saved.document : health ? documents.health : documents.privacy;
  useEffect(() => {
    let active = true;
    const key = "crimson:published-policy:" + type;
    void (async () => {
      try {
        const current = await apiGet<PrivacyDocument>("/privacy/current?document=" + type);
        if (!isDocument(current)) throw new Error("Invalid policy");
        if (active) setSaved({ type, document: current });
        await AsyncStorage.setItem(key, JSON.stringify(current)).catch(() => {});
      } catch {
        try {
          const cached = JSON.parse(await AsyncStorage.getItem(key) ?? "null");
          if (active && isDocument(cached)) setSaved({ type, document: cached });
        } catch { /* use the bundled policy offline */ }
      }
    })();
    return () => { active = false; };
  }, [type]);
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
      {!health && <HealthPrivacyLink onPress={onReadHealth} />}
    </View>
  );
}
