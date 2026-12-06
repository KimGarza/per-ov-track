import { useEffect, useState } from "react";
import { Pressable } from "react-native";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { useSubscription } from "@/src/providers/SubscriptionProvider";
import { usePrimaryPanel } from "./SideMenu";
export function FreeAccessNotice() {
  const { access } = useSubscription();
  const { styles: g } = useAppTheme();
  const openPanel = usePrimaryPanel();
  const [now, setNow] = useState(Date.now);
  const free = access?.accessKind === "free" && !!access.freeAccessEndsAt;
  useEffect(() => {
    if (!free) return;
    const timer = setInterval(() => setNow(Date.now()), 60000);
    return () => clearInterval(timer);
  }, [free]);
  if (access?.accessKind !== "free" || !access.freeAccessEndsAt) return null;
  const minutes = Math.max(0, Math.ceil((Date.parse(access.freeAccessEndsAt) - now) / 60000));
  const hours = Math.floor(minutes / 60);
  const remaining = hours >= 24 ? `${Math.floor(hours / 24)}d ${hours % 24}h` : hours ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Free access, view subscription plans"
      onPress={() => openPanel("billing")}
      style={[g.encouragement, { marginBottom: 0 }]}
    >
      <Text style={g.caption}>Free access · {remaining} left · View plans</Text>
    </Pressable>
  );
}
