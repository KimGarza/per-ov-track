import { Stack } from 'expo-router';
import { SideMenuProvider } from '@/components/SideMenu';
export const unstable_settings = { anchor: "calendar" };
export default function AppLayout() {
  return <SideMenuProvider><Stack screenOptions={{headerShown:false}}><Stack.Screen name="journal" options={{ animation: "fade" }} /></Stack></SideMenuProvider>;
}
