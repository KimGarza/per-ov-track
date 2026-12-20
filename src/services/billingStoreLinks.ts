import { Linking } from "react-native";
export type BillingStore = "app_store" | "play_store";
export const billingStores: BillingStore[] = ["app_store", "play_store"];

export function storeLabel(store: BillingStore) {
  return store === "app_store" ? "Apple" : "Google Play";
}
export function storeBillingUrl(store: BillingStore, action: "manage" | "refund") {
  if (store === "app_store") return action === "manage"
    ? "https://apps.apple.com/account/subscriptions" : "https://reportaproblem.apple.com/";
  return action === "manage"
    ? "https://play.google.com/store/account/subscriptions?package=app.crimsonrhythm"
    : "https://support.google.com/googleplay/answer/15574897";
}
export function openStoreBilling(store: BillingStore, action: "manage" | "refund") {
  return Linking.openURL(storeBillingUrl(store, action));
}
