import { router } from 'expo-router';
import { View } from 'react-native';
import { Text } from './Themed';
import { ActionButton } from './ActionButton';
import { useAppTheme } from './ThemeProvider';
import { useSubscription } from '@/src/providers/SubscriptionProvider';
export function FreeAccessNotice() {
  const { access } = useSubscription();
  const { styles: g } = useAppTheme();
  if (access?.accessKind !== 'free' || !access.freeAccessEndsAt) return null;
  return <View style={[g.encouragement, { gap: 8, marginBottom: 12 }]}>
    <Text style={g.body}>Free access ends {new Date(access.freeAccessEndsAt).toLocaleString()}.</Text>
    <ActionButton onPress={() => router.push('/subscribe?plans=1')}>Choose a plan</ActionButton>
  </View>;
}
