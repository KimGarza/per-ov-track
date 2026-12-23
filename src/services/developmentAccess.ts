import { Platform } from "react-native";

const isLoopback = (host: string) => host === "localhost" || host === "127.0.0.1" || host === "[::1]";

export function usesLocalBillingSimulation() {
  return __DEV__ && process.env.EXPO_PUBLIC_APP_ENV === "dev" &&
    Platform.OS === "web" && typeof window !== "undefined" &&
    isLoopback(window.location.hostname);
}

export function canUseDevShortcuts() {
  if (!__DEV__ || process.env.EXPO_PUBLIC_APP_ENV !== "dev") return false;
  return Platform.OS === "web" ? usesLocalBillingSimulation()
    : Platform.OS === "android" || Platform.OS === "ios";
}
