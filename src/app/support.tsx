import { router } from 'expo-router';
import { ScrollView } from 'react-native';
import { SupportContent } from '@/components/SupportContent';
import { useAppTheme } from '@/components/ThemeProvider';
export default function SupportScreen() {
  const { styles: g } = useAppTheme();
  return <ScrollView style={g.screen} contentContainerStyle={g.content}><SupportContent onClose={() => router.back()} /></ScrollView>;
}
