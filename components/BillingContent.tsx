import { userError } from "@/src/services/diagnostics";
import { LegalLinks } from "./LegalContent";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import type { PurchasesPackage } from "react-native-purchases";
import { useSubscription } from "@/src/providers/SubscriptionProvider";
import {
  billingTestMode,
  billingUnavailableReason,
  buyPackage,
  loadBilling,
  manageBilling,
  reconcileBilling,
} from "@/src/services/billing";
import { packageForPlan, subscriptionPlans } from "@/utils/billingPlans";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { ActionButton } from "./ActionButton";
export function BillingContent({ paywall = false }: { paywall?: boolean }) {
  const { status, access, refresh } = useSubscription();
  const { theme, styles: g } = useAppTheme();
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [storeActive, setStoreActive] = useState(false);
  const mounted = useRef(true);
  const locked = useRef(false);
  const userId = access?.billingId ?? "";
  const paid = access?.subscriptionActive === true;
  const unavailable = billingUnavailableReason();
  const testMode = billingTestMode();
  const run = useCallback(
    async (
      operation: "load" | "manage" | "purchase" | "recover",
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
      setMessage("");
      try {
        if (operation === "purchase" && item && !unavailable)
          await buyPackage(userId, item);
        if (operation === "recover" && !unavailable)
          await reconcileBilling(userId, true);
        if (operation === "manage" && !unavailable) await manageBilling(userId);
        // Only server verification can unlock tracking, including after a test purchase.
        const verified = await refresh(operation !== "load");
        if (!mounted.current) return;
        if (!verified) {
          if (operation !== "load")
            setMessage(
              "We could not verify your subscription. Please try again.",
            );
        } else if (operation === "recover")
          setMessage(
            verified.subscriptionActive
              ? "Your subscription is active."
              : "No active subscription was verified for this account. Check the store account used for your purchase.",
          );
        else if (operation === "purchase")
          setMessage(
            verified.subscriptionActive
              ? "Thank you! Your subscription is active."
              : "Your purchase is awaiting automatic verification. This can take a short time.",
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
            typeof error === "object" &&
            "userCancelled" in error &&
            error.userCancelled
          )
        )
          setMessage(
            userError(
              error,
              "Could not complete the subscription request. Please try again.",
            ),
          );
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
      if (mounted.current) return run("load");
    });
    return () => {
      mounted.current = false;
    };
  }, [run]);
  return (
    <View style={g.stack}>
      {testMode === "test-store" && !unavailable && (
        <Text style={g.eyebrow}>RevenueCat Test Store · No real charges</Text>
      )}
      {testMode === "store-sandbox" && !unavailable && (
        <Text style={g.caption}>
          Use an Apple sandbox or Google Play license tester account for test purchases.
        </Text>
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
                    !userId ||
                    busy ||
                    !!unavailable ||
                    !item ||
                    storeActive ||
                    status === "loading"
                  }
                  onPress={() => {
                    if (item) void run("purchase", item);
                  }}
                >
                  Choose {plan.id}
                </ActionButton>
              </View>
            );
          })}
          <Text style={g.caption}>
            Paid plans renew automatically until canceled in the App Store or Google Play.
          </Text>
          {storeActive && (
            <Text style={g.caption}>
              A purchase was found and is being checked automatically.
            </Text>
          )}
          {unavailable && <Text style={g.caption}>{unavailable}</Text>}
          {!unavailable && !busy && packages.length === 0 && (
            <Text style={g.caption}>
              Plans are not available yet. Please try again later.
            </Text>
          )}
        </>
      )}
      {!paywall && paid && (
        <ActionButton
          disabled={busy || !!unavailable}
          onPress={() => {
            void run("manage");
          }}
        >
          Manage subscription
        </ActionButton>
      )}
      {paywall && !paid && (
        <ActionButton
          variant="quiet"
          disabled={busy || !!unavailable || !userId}
          onPress={() => {
            void run("recover");
          }}
        >
          I already subscribed
        </ActionButton>
      )}
      {!userId && !unavailable && (
        <Text style={g.caption}>
          Checking your account before loading purchases…
        </Text>
      )}
      {!paywall && <LegalLinks />}
      {busy && <ActivityIndicator color={theme.colors.primaryAction} accessibilityLabel="Loading subscription" />}
      {!!message && (
        <Text accessibilityLiveRegion="polite" style={g.body}>
          {message}
        </Text>
      )}
    </View>
  );
}
