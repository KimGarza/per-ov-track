import { router } from 'expo-router';
import { ScrollView } from 'react-native';
import { ActionButton } from './ActionButton';
import { LegalContent } from './LegalContent';
import { useAppTheme } from './ThemeProvider';

export function LegalPage({ terms = false }: { terms?: boolean }) {
  const { styles: g } = useAppTheme();
  return (
    <ScrollView style={g.screen} contentContainerStyle={g.content}>
      <ActionButton onPress={() => {
        if (router.canGoBack()) router.back();
        else router.replace('/');
      }}>
        Back
      </ActionButton>
      <LegalContent terms={terms} />
    </ScrollView>
  );
}
