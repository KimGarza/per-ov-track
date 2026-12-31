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
  // Installed non-production releases always use the authenticated session preview.
  // A true native debug build can still exercise RevenueCat Test Store.
  if (nonProduction && (Platform.OS === 'android' || Platform.OS === 'ios') &&
      (!__DEV__ || process.env.EXPO_PUBLIC_BILLING_STORE_SANDBOX === 'true')) return 'session-preview';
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
  if ((environment && !['dev', 'stage', 'prod'].includes(environment)) || (!environment && !__DEV__)) reasons.push('Billing environment is not configured correctly.');
  const mode = billingTestMode();
  if (mode === 'session-preview') return ['This testing build uses session-only subscriptions; store checkout is disabled.'];
  if ((environment === 'dev' || environment === 'stage') && !mode) reasons.push(Platform.OS === 'android'
    ? 'Google Play test checkout is disabled in this build. Use a store testing build for test purchases.'
    : 'Store purchase testing is disabled in this build.');
  const key = billingKey(testStoreSdkKey)?.trim();
  if (mode === 'test-store' && !key?.startsWith('test_')) reasons.push('RevenueCat Test Store is not configured.');
  if (mode !== 'test-store' && key?.startsWith('test_')) reasons.push('This build requires a platform-specific RevenueCat key.');
  if (!key && mode !== 'test-store') reasons.push('Platform RevenueCat SDK key is missing.');
  return reasons;
}
export type BillingTrace = (step: string, state: 'waiting' | 'ok' | 'failed', detail?: string) => void;
async function sdkFor(userId: string, testStoreSdkKey?: string, trace?: BillingTrace) {
  trace?.('Validate platform and SDK configuration', 'waiting');
  const reason = billingUnavailableReason(testStoreSdkKey);
  if (reason) throw new Error(reason);
  if (!userId) throw new Error('Sign in to manage your subscription.');
  trace?.('Validate platform and SDK configuration', 'ok');
  trace?.('Initialize RevenueCat with billing account', 'waiting');
  const Purchases = (await import('react-native-purchases')).default;
  const apiKey = billingKey(testStoreSdkKey)!.trim();
  if (!(await Purchases.isConfigured())) Purchases.configure({ apiKey, appUserID: userId });
  else if (await Purchases.getAppUserID() !== userId) await Purchases.logIn(userId);
  trace?.('Initialize RevenueCat with billing account', 'ok');
  return Purchases;
}
export function loadBilling(userId: string, testStoreSdkKey?: string, trace?: BillingTrace) {
  return serialize(async () => {
    const sdk = await sdkFor(userId, testStoreSdkKey, trace);
    trace?.('Retrieve RevenueCat customer and entitlement', 'waiting');
    await sdk.invalidateCustomerInfoCache();
    const customerInfo = await sdk.getCustomerInfo();
    trace?.('Retrieve RevenueCat customer and entitlement', 'ok', customerInfo.entitlements?.active?.premium ? 'Premium active' : 'No active premium');
    trace?.('Retrieve current offering', 'waiting');
    const offerings = await sdk.getOfferings();
    trace?.('Retrieve current offering', offerings.current ? 'ok' : 'failed', offerings.current ? undefined : 'No current offering');
    return { customerInfo, packages: offerings.current?.availablePackages ?? [] };
  });
}
export function buyPackage(userId: string, item: PurchasesPackage, testStoreSdkKey?: string, trace?: BillingTrace) {
  return serialize(async () => {
    const sdk = await sdkFor(userId, testStoreSdkKey, trace);
    trace?.('Open checkout and receive store confirmation', 'waiting');
    const result = await sdk.purchasePackage(item);
    trace?.('Open checkout and receive store confirmation', 'ok');
    trace?.('Check purchase premium entitlement', result.customerInfo.entitlements?.active?.premium ? 'ok' : 'failed',
      result.customerInfo.entitlements?.active?.premium ? undefined : 'Store returned purchase but premium is not active yet');
    return result;
  });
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
        Constants.executionEnvironment === ExecutionEnvironment.StoreClient || billingTestMode() === 'session-preview') return;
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
