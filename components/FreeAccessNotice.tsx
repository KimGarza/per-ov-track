import { Pressable } from "react-native";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { useSubscription } from "@/src/providers/SubscriptionProvider";
import { usePrimaryPanel } from "./SideMenu";
export function FreeAccessNotice() {
  const { access } = useSubscription();
  const { styles: g } = useAppTheme();
  const openPanel = usePrimaryPanel();
  if (access?.accessKind !== "free" || !access.freeAccessEndsAt) return null;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Free access, view subscription plans"
      onPress={() => openPanel("billing")}
      style={[g.encouragement, { marginBottom: 0 }]}
    >
      <Text style={g.caption}>3-day free access · View plans</Text>
    </Pressable>
  );
}
