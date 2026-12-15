import AsyncStorage from "@react-native-async-storage/async-storage";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

export function TutorialTip({ account, tip, children }: { account: string; tip: string; children: string }) {
  const { theme, styles: g } = useAppTheme();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let active = true;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const key = `crimson:tutorial:${account}:${tip}`;
    void AsyncStorage.getItem(key).then(async (seen) => {
      if (seen || !active) return;
      await AsyncStorage.setItem(key, "seen");
      if (!active) return;
      setVisible(true);
      timeout = setTimeout(() => setVisible(false), 8000);
    }).catch(() => {});
    return () => {
      active = false;
      clearTimeout(timeout);
    };
  }, [account, tip]);

  if (!visible) return null;
  const color = theme.colors.primaryAction;
  return (
    <View style={{ pointerEvents: "none", position: "absolute", zIndex: 2, right: 8, bottom: "100%", paddingBottom: 4 }}>
      <View style={{ backgroundColor: theme.colors.surface, borderWidth: 1, borderColor: color, borderRadius: theme.radius.sm, paddingHorizontal: 10, paddingVertical: 4 }}>
        <Text accessibilityLiveRegion="polite" style={[g.caption, { color, fontStyle: "italic" }]}>{children}</Text>
        <View style={{ position: "absolute", bottom: -4, right: 12, width: 7, height: 7, transform: [{ rotate: "45deg" }], backgroundColor: theme.colors.surface, borderRightWidth: 1, borderBottomWidth: 1, borderColor: color }} />
      </View>
    </View>
  );
}
