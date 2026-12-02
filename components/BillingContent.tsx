import { LegalLinks } from './LegalContent';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import type { PurchasesPackage } from 'react-native-purchases';
import { useAuth } from '@/src/providers/AuthProvider';
import { useSubscription } from '@/src/providers/SubscriptionProvider';
import {
  billingTestMode,
  billingUnavailableReason,
  buyPackage,
  loadBilling,
  manageBilling,
  restoreBilling,
} from '@/src/services/billing';
import { packageForPlan, subscriptionPlans } from '@/utils/billingPlans';
import { Text } from './Themed';
import { useAppTheme } from './ThemeProvider';
import { ActionButton } from './ActionButton';
export function BillingContent({ paywall = false }: { paywall?: boolean }) {
  const { profile } = useAuth();
  const { status, access, refresh } = useSubscription();
  const { styles: g } = useAppTheme();
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [storeActive, setStoreActive] = useState(false);
  const mounted = useRef(true);
  const locked = useRef(false);
  const userId = access?.billingId ?? profile?.sub ?? '';
  const paid = access?.subscriptionActive === true;
  const unavailable = billingUnavailableReason();
  const run = useCallback(
    async (
      operation: 'load' | 'restore' | 'manage' | 'purchase',
      item?: PurchasesPackage,
    ) => {
      if (locked.current || !userId) return;
      locked.current = true;
      await Promise.resolve();
      if (!mounted.current) {
        locked.current = false;
        return;
      }
      setBusy(true);
      setMessage('');
      try {
        if (operation === 'purchase' && item && !unavailable)
          await buyPackage(userId, item);
        if (operation === 'restore' && !unavailable)
          await restoreBilling(userId);
        if (operation === 'manage' && !unavailable) await manageBilling(userId);
        // Only server verification can unlock tracking, including after a test purchase.
        const verified = await refresh();
        if (!mounted.current) return;
        if (!verified) {
          if (operation !== 'load')
            setMessage(
              'We could not verify your subscription. Please try again.',
            );
        } else if (operation === 'restore')
          setMessage(
            verified.subscriptionActive
              ? 'Your subscription is restored.'
              : 'No active subscription was found.',
          );
        else if (operation === 'purchase')
          setMessage(
            verified.subscriptionActive
              ? 'Thank you! Your subscription is active.'
              : 'Your purchase is awaiting verification. Tap Refresh status shortly.',
          );
        if (!unavailable) {
          const result = await loadBilling(userId);
          if (mounted.current) {
            setPackages(result.packages);
            setStoreActive(!!result.customerInfo.entitlements.active.premium);
          }
        }
      } catch (error) {
        if (
          mounted.current &&
          !(
            error &&
            typeof error === 'object' &&
            'userCancelled' in error &&
            error.userCancelled
          )
        )
          setMessage('Unable to complete this request. Please try again.');
      } finally {
        locked.current = false;
        if (mounted.current) setBusy(false);
      }
    },
    [userId, unavailable, refresh],
  );
  useEffect(() => {
    mounted.current = true;
    void Promise.resolve().then(() => {
      if (mounted.current) return run('load');
    });
    return () => {
      mounted.current = false;
    };
  }, [run]);
  return (
    <View style={g.stack}>
      {billingTestMode() && (
        <Text style={g.eyebrow}>Development test · No real money</Text>
      )}
      {paid ? (
        <Text style={g.sectionHeading}>Subscription active</Text>
      ) : (
        <>
          {subscriptionPlans.map((plan) => {
            const item = packageForPlan(packages, plan);
            return (
              <View key={plan.id} style={g.planOption}>
                <Text style={g.sectionHeading}>{plan.title}</Text>
                <Text style={g.heading}>
                  {item?.product.priceString ?? plan.price}
                  <Text style={g.body}> / {plan.period}</Text>
                </Text>
                <ActionButton
                  variant="primary"
                  disabled={
                    busy ||
                    !!unavailable ||
                    !item ||
                    storeActive ||
                    status === 'loading'
                  }
                  onPress={() => {
                    if (item) void run('purchase', item);
                  }}
                >
                  Choose {plan.id}
                </ActionButton>
              </View>
            );
          })}
          {storeActive && (
            <Text style={g.caption}>
              A purchase was found. Refresh or restore it to verify access to
              this account.
            </Text>
          )}
          {!paywall && unavailable && (
            <Text style={g.caption}>{unavailable}</Text>
          )}
          {!unavailable && !busy && packages.length === 0 && (
            <Text style={g.caption}>
              Plans are not available yet. Please try again later.
            </Text>
          )}
        </>
      )}
      {paywall && (
        <ActionButton
          variant="quiet"
          disabled={busy || !!unavailable}
          onPress={() => {
            void run('restore');
          }}
        >
          Restore a purchase
        </ActionButton>
      )}
      {!paywall && (
        <View style={g.tagRow}>
          <ActionButton
            disabled={busy || !!unavailable}
            onPress={() => {
              void run('restore');
            }}
          >
            Restore purchases
          </ActionButton>
          <ActionButton
            disabled={busy}
            onPress={() => {
              void run('load');
            }}
          >
            Refresh status
          </ActionButton>
          {paid && (
            <ActionButton
              disabled={busy || !!unavailable}
              onPress={() => {
                void run('manage');
              }}
            >
              Manage subscription
            </ActionButton>
          )}
        </View>
      )}
      {
        <Text style={g.caption}>
          Both plans include full access. Subscriptions renew automatically
          until canceled. The checkout shows the final price and renewal terms.
          Deleting the app or your account does not cancel a subscription.
        </Text>
      }
      <LegalLinks />
      {busy && <ActivityIndicator accessibilityLabel="Loading subscription" />}
      {!!message && (
        <Text accessibilityLiveRegion="polite" style={g.body}>
          {message}
        </Text>
      )}
    </View>
  );
}
