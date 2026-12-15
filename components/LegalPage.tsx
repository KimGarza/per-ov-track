import { router } from 'expo-router';
import { ScrollView } from 'react-native';
import { ActionButton } from './ActionButton';
import { LegalContent } from './LegalContent';
import { PrivacyNotice } from './PrivacyNotices';
import { useAppTheme } from './ThemeProvider';

export function LegalPage({ terms = false, health = false }: { terms?: boolean; health?: boolean }) {
  const { styles: g } = useAppTheme();
  return (
    <ScrollView style={g.screen} contentContainerStyle={g.content}>
      <ActionButton onPress={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/');
      }}>
        Back
      </ActionButton>
      {health ? <PrivacyNotice health /> : <LegalContent terms={terms} />}
    </ScrollView>
  );
}
