import { ScrollView } from 'react-native';
import { SupportContent } from '@/components/SupportContent';
import { SurfacePage, backToPreviousScreen } from '@/components/SurfacePage';
import { Text } from '@/components/Themed';
import { useAppTheme } from '@/components/ThemeProvider';
export default function SupportScreen() {
  const { styles: g } = useAppTheme();
  return <SurfacePage><ScrollView contentContainerStyle={g.content} keyboardShouldPersistTaps="handled">
    <Text accessibilityRole="header" style={g.heading}>Help &amp; Support</Text>
    <SupportContent onClose={backToPreviousScreen} />
  </ScrollView></SurfacePage>;
}
