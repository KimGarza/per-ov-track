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

export function canUseDevShortcuts(allowInstalledDevTool = false) {
  if (Platform.OS === "web") return usesLocalBillingSimulation();
  // Release-mode Play/TestFlight dev builds may opt in to specific developer tools.
  // Other developer tools retain the debug-only requirement.
  return (__DEV__ || allowInstalledDevTool) && process.env.EXPO_PUBLIC_APP_ENV === "dev" &&
    (Platform.OS === "android" || Platform.OS === "ios");
}
