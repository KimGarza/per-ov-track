import { Redirect, router } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from '@/components/Themed';
import { BillingContent } from '@/components/BillingContent';
import { ActionButton } from '@/components/ActionButton';
import { useAppTheme } from '@/components/ThemeProvider';
import { useAuth } from '@/src/providers/AuthProvider';
import { useSubscription } from '@/src/providers/SubscriptionProvider';
export default function SubscribeScreen() {
  const { styles: g } = useAppTheme();
  const { signOut } = useAuth();
  const { status } = useSubscription();
  if (status === 'active') return <Redirect href="/(tabs)" />;
  return <SafeAreaView style={g.screen}><ScrollView contentContainerStyle={g.content}>
    <View style={[g.card, g.stack]}>
      <Text accessibilityRole="header" style={g.heading}>Choose your plan</Text>
      <Text style={g.body}>One subscription. Full access to Crimson Rhythm.</Text>
      <BillingContent />
      <View style={g.tagRow}>
        <ActionButton onPress={() => router.push('/account')}>My account</ActionButton>
        <ActionButton onPress={() => router.push('/support')}>Help &amp; Support</ActionButton>
        <ActionButton onPress={() => { void signOut(); }}>Sign out</ActionButton>
      </View>
    </View>
  </ScrollView></SafeAreaView>;
}
