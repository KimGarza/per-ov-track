import { useState } from 'react';
import { Redirect } from 'expo-router';
import { ScrollView } from 'react-native';
import { AccountContent } from '@/components/AccountContent';
import { useAppTheme } from '@/components/ThemeProvider';
import { ActionButton } from '@/components/ActionButton';
import { Text } from '@/components/Themed';
import { useSubscription } from '@/src/providers/SubscriptionProvider';
export default function AccountScreen() {
  const { status } = useSubscription();
  const { styles: g } = useAppTheme();
  const [section, setSection] = useState<'account' | 'account-options' | 'password' | 'delete-account' | 'privacy'>('account');
  if (status === 'active') return <Redirect href="/(tabs)?panel=account" />;
  return <ScrollView style={g.screen} contentContainerStyle={g.content}>
    {section !== 'account' && <ActionButton onPress={() => setSection(section === 'password' || section === 'delete-account' ? 'account-options' : 'account')}>‹ Back</ActionButton>}
    {section === 'privacy' ? <Text style={g.body}>Your cycle and journal records sync to your private account. Subscription purchases are managed by RevenueCat and Apple or Google. Account deletion remains available under Account options. Deleting an account does not cancel a store subscription.</Text> : <AccountContent section={section} onNavigate={setSection} />}
  </ScrollView>;
}
