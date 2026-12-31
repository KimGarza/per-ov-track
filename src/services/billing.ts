import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import type { PurchasesPackage } from 'react-native-purchases';

let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(work: () => Promise<T>): Promise<T> {
  const result = queue.then(work, work);
  queue = result.catch(() => {});
  return result;
}
export function billingTestMode() {
  const environment = process.env.EXPO_PUBLIC_APP_ENV;
  const nonProduction = environment === 'dev' || environment === 'stage';
  // Store testing profiles explicitly opt in; Google Play license testing is controlled by Play.
  if (nonProduction && process.env.EXPO_PUBLIC_BILLING_STORE_SANDBOX === 'true') return 'store-sandbox';
  return __DEV__ && (nonProduction || !environment) ? 'test-store' : null;
}
function billingKey(testStoreSdkKey?: string) {
  return billingTestMode() === 'test-store' ? (process.env.EXPO_PUBLIC_REVENUECAT_TEST_KEY?.trim() || testStoreSdkKey) : Platform.OS === 'android' ? process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY : process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY;
}
export function billingUnavailableReason(testStoreSdkKey?: string): string | null {
  return billingUnavailableReasons(testStoreSdkKey)[0] ?? null;
}
export function billingUnavailableReasons(testStoreSdkKey?: string): string[] {
  const reasons: string[] = [];
  if (Platform.OS !== 'android' && Platform.OS !== 'ios') reasons.push('Open the installed Android or iPhone app to subscribe.');
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) reasons.push('Use a Crimson Rhythm development build to test purchases.');
  const environment = process.env.EXPO_PUBLIC_APP_ENV;
  if (environment && !['dev', 'stage', 'prod'].includes(environment)) reasons.push('Billing environment is not configured correctly.');
  const mode = billingTestMode();
  if ((environment === 'dev' || environment === 'stage') && !mode) reasons.push(Platform.OS === 'android'
    ? 'Google Play test checkout is disabled in this build. Use a store testing build for test purchases.'
    : 'Store purchase testing is disabled in this build.');
  const key = billingKey(testStoreSdkKey)?.trim();
  if (mode === 'test-store' && !key?.startsWith('test_')) reasons.push('RevenueCat Test Store is not configured.');
  if (mode !== 'test-store' && key?.startsWith('test_')) reasons.push('This build requires a platform-specific RevenueCat key.');
  if (!key && mode !== 'test-store') reasons.push('Platform RevenueCat SDK key is missing.');
  return reasons;
}
async function sdkFor(userId: string, testStoreSdkKey?: string) {
  const reason = billingUnavailableReason(testStoreSdkKey);
  if (reason) throw new Error(reason);
  if (!userId) throw new Error('Sign in to manage your subscription.');
  const Purchases = (await import('react-native-purchases')).default;
  const apiKey = billingKey(testStoreSdkKey)!.trim();
  if (!(await Purchases.isConfigured())) Purchases.configure({ apiKey, appUserID: userId });
  else if (await Purchases.getAppUserID() !== userId) await Purchases.logIn(userId);
  return Purchases;
}
export function loadBilling(userId: string, testStoreSdkKey?: string) {
  return serialize(async () => {
    const sdk = await sdkFor(userId, testStoreSdkKey);
    await sdk.invalidateCustomerInfoCache();
    const customerInfo = await sdk.getCustomerInfo();
    const offerings = await sdk.getOfferings();
    return { customerInfo, packages: offerings.current?.availablePackages ?? [] };
  });
}
export function buyPackage(userId: string, item: PurchasesPackage, testStoreSdkKey?: string) {
  return serialize(async () => (await sdkFor(userId, testStoreSdkKey)).purchasePackage(item));
}
export function restoreBilling(userId: string, testStoreSdkKey?: string) {
  return serialize(async () => (await sdkFor(userId, testStoreSdkKey)).restorePurchases());
}
export function manageBilling(userId: string, testStoreSdkKey?: string) {
  return serialize(async () => (await sdkFor(userId, testStoreSdkKey)).showManageSubscriptions());
}
export function clearBillingIdentity() {
  return serialize(async () => {
    if ((Platform.OS !== 'android' && Platform.OS !== 'ios') ||
        Constants.executionEnvironment === ExecutionEnvironment.StoreClient) return;
    const sdk = (await import('react-native-purchases')).default;
    if (await sdk.isConfigured() && !(await sdk.isAnonymous())) await sdk.logOut();
  });
}

export function reconcileBilling(userId: string, interactive = false, testStoreSdkKey?: string) {
  return serialize(async () => {
    const sdk = await sdkFor(userId, testStoreSdkKey);
    if (interactive) return sdk.restorePurchases();
    await sdk.invalidateCustomerInfoCache();
    const info = await sdk.getCustomerInfo();
    // Only silently reconcile a subscription already recognized for this custom account.
    // Unknown store receipts require the contextual user-authorized recovery flow.
    if (info.entitlements.active.premium) { await sdk.syncPurchases(); return sdk.getCustomerInfo(); }
    return info;
  });
}
