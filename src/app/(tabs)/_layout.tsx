import { Stack } from 'expo-router';
import { SideMenuProvider } from '@/components/SideMenu';
export const unstable_settings = { anchor: "index" };
export default function AppLayout() {
  return <SideMenuProvider><Stack screenOptions={{headerShown:false}} /></SideMenuProvider>;
}
