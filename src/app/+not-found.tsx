import { Link, Redirect } from 'expo-router';
import { useAuth } from '@/src/providers/AuthProvider';
import { useSubscription } from '@/src/providers/SubscriptionProvider';
import { entryRoute } from '@/src/services/entryRoute';
import { SurfacePage } from '@/components/SurfacePage';
import { StyleSheet } from 'react-native';

import { useAppTheme } from '@/components/ThemeProvider';
import { Text, View } from '@/components/Themed';

export default function NotFoundScreen() {
  const { theme } = useAppTheme();
  const destination = entryRoute(useAuth());
  const { canEnter } = useSubscription();
  if (destination !== "subscribe" || !canEnter) return <Redirect href={`/${destination}`} />;
  return (
    <SurfacePage>
      <View style={[styles.container, { backgroundColor: theme.colors.surface }]}>
        <Text style={styles.title}>This screen doesn&apos;t exist.</Text>

        <Link href="/" style={styles.link}>
          <Text style={[styles.linkText, { color: theme.colors.rose }]}>Go to home screen!</Text>
        </Link>
      </View>
    </SurfacePage>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 20,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
  },
  link: {
    marginTop: 15,
    paddingVertical: 15,
  },
  linkText: {
    fontSize: 14,
  },
});
