import { VelvetSurface } from "./FaithBackdrop";
import { router, Stack } from "expo-router";
import { Pressable, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { ReactNode } from "react";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";

export function backToPreviousScreen() {
  if (router.canGoBack()) router.back();
  else router.replace("/");
}

export function BackButton({ onPress }: { onPress: () => void }) {
  const { styles: g } = useAppTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onPress}
    style={{ minHeight: 44, justifyContent: "center" }}>
    <Text style={g.label}>← Back</Text>
  </Pressable>;
}

export function SurfaceHeader({ onBack, children }: { onBack: () => void; children?: ReactNode }) {
  const { theme } = useAppTheme();
  return <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: theme.spacing.md }}>
    <BackButton onPress={onBack} />
    {children}
  </View>;
}

export function SurfacePage({ children, onBack = backToPreviousScreen, header }: { children: ReactNode; onBack?: () => void; header?: ReactNode }) {
  const { theme } = useAppTheme();
  return <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.surface }}>
    <VelvetSurface />
    <Stack.Screen options={{ headerShown: false }} />
    {header ?? <SurfaceHeader onBack={onBack} />}
    {children}
  </SafeAreaView>;
}
