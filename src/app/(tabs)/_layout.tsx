import { Platform } from 'react-native';
import { Stack } from 'expo-router';
import { SideMenuProvider } from '@/components/SideMenu';
import { useAppTheme } from '@/components/ThemeProvider';
export const unstable_settings = { anchor: "calendar" };
export default function AppLayout() {
  const { theme } = useAppTheme();
  return <SideMenuProvider><Stack screenOptions={{headerShown:false}}><Stack.Screen name="journal" options={{ animation: Platform.OS === "android" ? "none" : "fade", contentStyle: { backgroundColor: theme.colors.background } }} /></Stack></SideMenuProvider>;
}
