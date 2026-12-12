import { useAppTheme } from '@/components/ThemeProvider';
import { useAuth } from '@/src/providers/AuthProvider';
import { takeSignedOutNotice } from '@/src/services/auth';
import { useRouter } from 'expo-router';
import { useEffect } from 'react';
import { Text, View } from 'react-native';

export default function WelcomeScreen() {
  const router = useRouter();
  const { session } = useAuth();
  const { theme } = useAppTheme();

  useEffect(() => {
    if (session) {
      router.replace('/');
      return;
    }
    const timer = setTimeout(() => {
      const notice = takeSignedOutNotice();
      if (notice) router.replace({ pathname: '/sign-in', params: { notice } });
      else router.replace('/sign-in');
    }, 2000);
    return () => clearTimeout(timer);
  }, [session, router]);

  if (session) return null;
  return (
    <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
      <Text accessibilityRole="header" style={{ fontFamily: theme.fonts.heading, fontSize: 48, color: theme.colors.onBackground }}>
        Welcome
      </Text>
    </View>
  );
}
