import { Stack } from 'expo-router';
import { SideMenuProvider } from '@/components/SideMenu';
import { useAppTheme } from '@/components/ThemeProvider';
export const unstable_settings = { anchor: "calendar" };
export default function AppLayout() {
  const { name, theme } = useAppTheme();
  return <SideMenuProvider><Stack screenOptions={{ headerShown: false, orientation: "portrait",
    contentStyle: { backgroundColor: name === "grace" ? "transparent" : theme.colors.background } }}>
    <Stack.Screen name="journal" options={{ animation: "none", orientation: "default" }} />
  </Stack></SideMenuProvider>;
}
