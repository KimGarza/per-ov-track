import { Platform } from 'react-native';

export function isDevelopmentBrowser(): boolean {
  const environment = process.env.EXPO_PUBLIC_APP_ENV;
  return __DEV__ && Platform.OS === 'web' && (!environment || environment === 'dev')
    && typeof window !== 'undefined'
    && ['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname);
}

export function canTrySubscriptionPreview() {
  return Platform.OS === 'web' && typeof window !== 'undefined' &&
    (process.env.EXPO_PUBLIC_APP_ENV === 'dev' || isDevelopmentBrowser());
}

// A request hint only: the backend separately checks its own environment.
export function developmentBrowserHeaders(): Record<string, string> {
  return isDevelopmentBrowser() ? { 'X-Crimson-Dev-Browser': '1' } : {};
}
