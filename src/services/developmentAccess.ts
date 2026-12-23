import { Platform } from 'react-native';

// Only the explicit, session-scoped keyboard preview is available in dev.
export function canTrySubscriptionPreview() {
  return Platform.OS === 'web' && typeof window !== 'undefined' &&
    process.env.EXPO_PUBLIC_APP_ENV === 'dev';
}
