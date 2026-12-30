import type { PurchasesPackage } from 'react-native-purchases';
export const subscriptionPlans = [
  { id: 'monthly', title: 'Monthly', price: '$1.99', period: 'month', amount: 1.99, type: 'MONTHLY' },
  { id: 'annual', title: 'Annual', price: '$20', period: 'year', amount: 20, type: 'ANNUAL' },
] as const;
type SubscriptionPlan = Omit<typeof subscriptionPlans[number], 'price' | 'amount'> & { price: string; amount: number };
export function plansForPlatform(platform: string): SubscriptionPlan[] {
  return subscriptionPlans.map(plan => {
    const amount = platform === 'android' ? (plan.id === 'monthly' ? 2 : 20)
      : platform === 'ios' ? (plan.id === 'monthly' ? 1.99 : 19.99) : plan.amount;
    return { ...plan, amount, price: '$' + amount.toFixed(2).replace(/\.00$/, '') };
  });
}
export function packageForPlan(packages: PurchasesPackage[], plan: SubscriptionPlan) {
  const productId = plan.id === 'monthly' ? process.env.EXPO_PUBLIC_REVENUECAT_MONTHLY_PRODUCT_ID ?? 'crimson_monthly' : process.env.EXPO_PUBLIC_REVENUECAT_ANNUAL_PRODUCT_ID ?? 'crimson_annual';
  return packages.find(item => item.packageType === plan.type && item.product.identifier.split(':')[0] === productId &&
    (item.product.currencyCode !== 'USD' || Math.abs(item.product.price - plan.amount) < 0.005));
}
