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

export function canUseDevShortcuts() {
  if (Platform.OS === "web") return usesLocalBillingSimulation();
  return __DEV__ && process.env.EXPO_PUBLIC_APP_ENV === "dev" &&
    (Platform.OS === "android" || Platform.OS === "ios");
}
