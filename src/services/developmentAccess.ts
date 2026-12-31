import { Platform } from "react-native";

const isLoopback = (host: string) => host === "localhost" || host === "127.0.0.1" || host === "[::1]";

export function usesLocalBillingSimulation() {
  const environment = process.env.EXPO_PUBLIC_APP_ENV;
  const devApi = /\/dev\/?$/.test(process.env.EXPO_PUBLIC_API_URL?.trim() ?? "");
  const dev = environment === "dev" || (!environment && devApi);
  return __DEV__ && dev &&
    Platform.OS === "web" && typeof window !== "undefined" &&
    isLoopback(window.location.hostname);
}

export function canUseDevShortcuts(allowInstalledDevBillingPreview = false) {
  if (Platform.OS === "web") return usesLocalBillingSimulation();
  // Release-mode Play/TestFlight dev builds may opt in to billing previews.
  // Other developer tools retain the debug-only requirement.
  return (__DEV__ || allowInstalledDevBillingPreview) && process.env.EXPO_PUBLIC_APP_ENV === "dev" &&
    (Platform.OS === "android" || Platform.OS === "ios");
}
