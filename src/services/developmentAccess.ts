import { Platform } from 'react-native';

// Public request hint, never authorization. The server separately enforces dev-only access.
export function developmentBrowserHeaders(): Record<string, string> {
  return __DEV__ && Platform.OS === 'web' && process.env.EXPO_PUBLIC_APP_ENV === 'dev'
    ? { 'X-Crimson-Dev-Browser': '1' } : {};
}
