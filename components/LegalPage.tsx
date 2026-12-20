import { useState } from 'react';
import { router, Stack } from 'expo-router';
import { Pressable, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LegalContent } from './LegalContent';
import { PrivacyNotice } from './PrivacyNotices';
import { Text } from './Themed';
import { useAppTheme } from './ThemeProvider';
import { SurfaceHeader } from './SurfacePage';
import type { TermsDocument } from '@/src/services/publishedTerms';

export function LegalViewer({ terms, health, document, onBack }: {
  terms?: boolean;
  health?: boolean;
  document?: TermsDocument;
  onBack: () => void;
}) {
  const { theme, styles: g } = useAppTheme();
  const [readingHealth, setReadingHealth] = useState(false);
  const back = readingHealth ? () => setReadingHealth(false) : onBack;
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.surface }}>
      <SurfaceHeader onBack={back}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close document" onPress={onBack}
          style={{ minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Text style={[g.label, { fontSize: 22 }]}>×</Text>
        </Pressable>
      </SurfaceHeader>
      <ScrollView contentContainerStyle={g.content}>
        {terms ? <LegalContent terms termsDocument={document} /> :
          <PrivacyNotice health={health || readingHealth} onReadHealth={() => setReadingHealth(true)} />}
      </ScrollView>
    </SafeAreaView>
  );
}

export function LegalPage({ terms = false, health = false }: { terms?: boolean; health?: boolean }) {
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <LegalViewer terms={terms} health={health} onBack={() => {
        if (router.canGoBack()) router.back();
        else router.replace("/");
      }} />
    </>
  );
}
