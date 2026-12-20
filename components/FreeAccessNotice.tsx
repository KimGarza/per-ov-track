import { Pressable } from "react-native";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { useSubscription } from "@/src/providers/SubscriptionProvider";
import { usePrimaryPanel } from "./SideMenu";

export function FreeAccessNotice({ compact = false }: { compact?: boolean }) {
  const { access } = useSubscription();
  const { theme } = useAppTheme();
  const openPanel = usePrimaryPanel();
  if (access?.accessKind !== "free" || !access.active) return null;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Free trial, view plans"
      onPress={() => openPanel("billing")}
      style={{ minHeight: compact ? 24 : 44, justifyContent: "center", alignItems: compact ? "flex-start" : "center", flexShrink: 1 }}>
      <Text style={{ color: theme.colors.onBackground, fontFamily: "CormorantGaramond", fontStyle: "italic", fontSize: compact ? 14 : 16, textAlign: compact ? "left" : "center" }}>
        Free trial · View plans
      </Text>
    </Pressable>
  );
}
