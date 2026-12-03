import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import type { PurchasesPackage } from 'react-native-purchases';

let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work, work);
  queue = result.catch(() => {});
  return result;
}
export function billingTestMode() { return process.env.EXPO_PUBLIC_APP_ENV === 'dev' || process.env.EXPO_PUBLIC_APP_ENV === 'stage' || (!process.env.EXPO_PUBLIC_APP_ENV && __DEV__); }
function billingKey() {
  return billingTestMode() ? process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY : Platform.OS === 'android' ? process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY : process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY;
}
export function billingUnavailableReason(): string | null {
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') return 'Open the installed Android or iPhone app to subscribe.';
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return 'Use a Crimson Rhythm development build to test purchases.';
  if (billingTestMode() && !__DEV__) return 'Test purchases require a development build. Real payments are disabled in this environment.';
  if (process.env.EXPO_PUBLIC_APP_ENV && !['dev','stage','prod'].includes(process.env.EXPO_PUBLIC_APP_ENV)) return 'Billing environment is not configured correctly.';
  const key = billingKey()?.trim();
  if (billingTestMode() && !key?.startsWith('test_')) return 'RevenueCat Test Store is not configured. No real payments will be made.';
  if (!billingTestMode() && key?.startsWith('test_')) return 'Test Store keys cannot be used in production.';
  return key ? null : 'Subscriptions are not available in this build yet.';
}
async function sdkFor(userId: string) {
  const reason = billingUnavailableReason();
  if (reason) throw new Error(reason);
  if (!userId) throw new Error('Sign in to manage your subscription.');
  const Purchases = (await import('react-native-purchases')).default;
  const apiKey = billingKey()!.trim();
  if (!(await Purchases.isConfigured())) Purchases.configure({ apiKey, appUserID: userId });
  else if (await Purchases.getAppUserID() !== userId) await Purchases.logIn(userId);
  return Purchases;
}
export function loadBilling(userId: string) {
  return serialize(async () => {
    const sdk = await sdkFor(userId);
    await sdk.invalidateCustomerInfoCache();
    const customerInfo = await sdk.getCustomerInfo();
    const offerings = await sdk.getOfferings();
    return { customerInfo, packages: offerings.current?.availablePackages ?? [] };
  });
}
export function buyPackage(userId: string, item: PurchasesPackage) {
  return serialize(async () => (await sdkFor(userId)).purchasePackage(item));
}
export function restoreBilling(userId: string) {
  return serialize(async () => (await sdkFor(userId)).restorePurchases());
}
export function manageBilling(userId: string) {
  return serialize(async () => (await sdkFor(userId)).showManageSubscriptions());
}
export function clearBillingIdentity() {
  return serialize(async () => {
    if (billingUnavailableReason()) return;
    const sdk = (await import('react-native-purchases')).default;
    if (await sdk.isConfigured() && !(await sdk.isAnonymous())) await sdk.logOut();
  });
}

export function reconcileBilling(userId: string, interactive = false) {
  return serialize(async () => {
    const sdk = await sdkFor(userId);
    if (interactive) return sdk.restorePurchases();
    await sdk.invalidateCustomerInfoCache();
    const info = await sdk.getCustomerInfo();
    // Only silently reconcile a subscription already recognized for this custom account.
    // Unknown store receipts require the contextual user-authorized recovery flow.
    if (info.entitlements.active.premium) { await sdk.syncPurchases(); return sdk.getCustomerInfo(); }
    return info;
  });
}
