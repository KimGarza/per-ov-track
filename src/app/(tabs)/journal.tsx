import { router } from 'expo-router';
import { ActionButton } from '@/components/ActionButton';
import { ScrollView } from 'react-native';
import { JournalContent } from '@/components/JournalContent';
import { useAppTheme } from '@/components/ThemeProvider';
export default function JournalContentScreen() {
  const { styles } = useAppTheme();
  return <ScrollView style={styles.screen} contentContainerStyle={styles.content}><ActionButton onPress={() => router.replace('/(tabs)')}>Back to calendar</ActionButton><JournalContent /></ScrollView>;
}
