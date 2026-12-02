import { ScrollView } from 'react-native';
import { LegalContent } from '@/components/LegalContent';
import { useAppTheme } from '@/components/ThemeProvider';
export default function Privacy() {
  const { styles: g } = useAppTheme();
  return (
    <ScrollView style={g.screen} contentContainerStyle={g.content}>
      <LegalContent />
    </ScrollView>
  );
}
