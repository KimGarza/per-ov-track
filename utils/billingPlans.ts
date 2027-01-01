import type { PurchasesPackage } from 'react-native-purchases';

export const subscriptionPlans = [
  { id: 'monthly', title: 'Monthly', price: '$2.99', period: 'month', amount: 2.99, type: 'MONTHLY' },
  { id: 'annual', title: 'Annual', price: '$19.99', period: 'year', amount: 19.99, type: 'ANNUAL' },
] as const;

type SubscriptionPlan = Omit<typeof subscriptionPlans[number], 'price' | 'amount'> & {
  price: string; amount: number; productId: string | null; catalogAmount: number;
};
type TestMode = 'test-store' | 'store-sandbox' | 'session-preview' | null;

// The store identifiers are the products attached to premium in the default
// RevenueCat offering. Google Play base plans share a subscription ID, so
// removing the suffix would prevent us from distinguishing the two plans.
const storeProducts = {
  android: { monthly: 'crimson_rhythm_access:monthly', annual: 'crimson_rhythm_access:yearly' },
  ios: { monthly: 'crimson_monthly', annual: 'crimson_yearly' },
  test: { monthly: 'subscription_monthly_no_trial', annual: 'yearly_subscription_no_trial' },
} as const;

// These amounts are for validating the existing, non-charging Test Store only.
const testCatalogAmounts = { monthly: 2, annual: 20 } as const;

export function plansForPlatform(platform: string, testMode: TestMode = null): SubscriptionPlan[] {
  const products = platform === 'android' || platform === 'ios'
    ? storeProducts[testMode === 'test-store' ? 'test' : platform]
    : null;
  return subscriptionPlans.map(plan => {
    return { ...plan, productId: products?.[plan.id] ?? null,
      catalogAmount: testMode === 'test-store' ? testCatalogAmounts[plan.id] : plan.amount };
  });
}

function priceMatches(item: PurchasesPackage, plan: SubscriptionPlan) {
  return item.product.currencyCode !== 'USD' || Math.abs(item.product.price - plan.catalogAmount) < 0.005;
}

export function packageForPlan(packages: PurchasesPackage[], plan: SubscriptionPlan) {
  return packages.find(item => plan.productId !== null && item.packageType === plan.type &&
    item.product.identifier === plan.productId && priceMatches(item, plan));
}

/** Only store catalog metadata, never raw store payloads or account identifiers. */
export function planUnavailableReasons(packages: PurchasesPackage[], plan: SubscriptionPlan): string[] {
  if (packageForPlan(packages, plan)) return [];
  if (!plan.productId) return ['No purchase product is configured for this platform.'];
  const expected = `Expected ${plan.productId} · ${plan.type} · USD ${plan.catalogAmount.toFixed(2)}.`;
  if (!packages.length) return ['No packages returned by the current RevenueCat offering.', expected];
  const matching = packages.filter(item => item.product.identifier === plan.productId);
  const reasons = [expected];
  if (!matching.length) reasons.push('Expected store product is missing from the offering.');
  else {
    if (!matching.some(item => item.packageType === plan.type)) reasons.push('RevenueCat package type does not match the plan.');
    if (!matching.some(item => priceMatches(item, plan))) reasons.push('Store USD price does not match the expected plan price.');
    if (reasons.length === 1) reasons.push('No single package matches all plan requirements.');
  }
  for (const item of (matching.length ? matching : packages)) {
    reasons.push(`Received ${item.product.identifier} · ${item.packageType} · ${item.product.currencyCode} ${item.product.price}.`);
  }
  return [...new Set(reasons)];
}
