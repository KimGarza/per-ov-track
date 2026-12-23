import { Platform } from 'react-native';

// The web purchase preview requires an explicit keyboard shortcut.
export function canTrySubscriptionPreview() {
  return Platform.OS === 'web' && typeof window !== 'undefined' &&
    process.env.EXPO_PUBLIC_APP_ENV === 'dev';
}

export function canDismissAndroidDevPaywall() {
  const environment = process.env.EXPO_PUBLIC_APP_ENV;
  return Platform.OS === 'android' && typeof __DEV__ !== 'undefined' && __DEV__ &&
    (environment === 'dev' || (!environment && /\/dev\/?$/.test(process.env.EXPO_PUBLIC_API_URL?.trim() ?? '')));
}
