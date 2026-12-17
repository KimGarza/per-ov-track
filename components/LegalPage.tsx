import { router, Stack } from 'expo-router';
import { Pressable, ScrollView, Text } from 'react-native';
import { LegalContent } from './LegalContent';
import { PrivacyNotice } from './PrivacyNotices';
import { useAppTheme } from './ThemeProvider';

export function LegalPage({ terms = false, health = false }: { terms?: boolean; health?: boolean }) {
  const { styles: g } = useAppTheme();
  return (
    <ScrollView style={g.screen} contentContainerStyle={g.content}>
      <Stack.Screen options={{ headerLeft: () => <Pressable accessibilityRole="button" accessibilityLabel="Back"
        hitSlop={12} onPress={() => {
          if (router.canGoBack()) router.back();
          else router.replace("/");
        }}><Text style={[g.label, { fontSize: 24 }]}>←</Text></Pressable> }} />
      {health ? <PrivacyNotice health /> : <LegalContent terms={terms} />}
    </ScrollView>
  );
}
