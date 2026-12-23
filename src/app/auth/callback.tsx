import { useEffect, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';

import { defaultStyles, defaultTheme } from '@/constants/Theme';
import { useAuth } from '@/src/providers/AuthProvider';
import { entryRoute } from '@/src/services/entryRoute';

if (Platform.OS === 'web') WebBrowser.maybeCompleteAuthSession();

export default function AuthCallback() {
  const router = useRouter();
  const auth = useAuth();
  const { ready, session } = auth;
  const destination = entryRoute(auth);
  const [timedOut, setTimedOut] = useState(false);

  useEffect(() => {
    if (ready && session) router.replace(`/${destination}`);
  }, [ready, session, router, destination]);

  useEffect(() => {
    if (!ready || session) return;
    const timeout = setTimeout(() => setTimedOut(true), 15000);
    return () => clearTimeout(timeout);
  }, [ready, session]);

  return (
    <View style={[defaultStyles.screen, defaultStyles.stack, { alignItems: 'center', justifyContent: 'center', padding: defaultTheme.spacing.lg }]}>
      {!timedOut && <ActivityIndicator color={defaultTheme.colors.primaryAction} />}
      <Text style={defaultStyles.body}>{session ? 'Opening your calendar…' : timedOut ? 'Sign-in did not finish.' : 'Finishing sign in…'}</Text>
      {timedOut && !session && (
        <Pressable accessibilityRole="button" onPress={() => router.replace('/welcome')} style={defaultStyles.textAction}>
          <Text style={defaultStyles.linkText}>Return to sign in</Text>
        </Pressable>
      )}
    </View>
  );
}
