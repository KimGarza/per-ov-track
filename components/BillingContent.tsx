import { HistoryModal } from "./HistoryModal";
import { useAuth } from "@/src/providers/AuthProvider";
import { apiPost } from "@/src/services/api";
import { usesLocalBillingSimulation } from "@/src/services/developmentAccess";
import { useDevShortcut } from "@/hooks/useDevShortcut";
import { refreshSession } from "@/src/services/auth";
import { userError } from "@/src/services/diagnostics";
import { LegalViewer } from "./LegalPage";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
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
import { StoreBillingActions } from "./StoreBillingActions";
async function submitPreview(token: string, change: { plan: "monthly" | "annual" } | { action: "cancel" | "end" }) {
  if (!usesLocalBillingSimulation()) return apiPost("/billing/dev-preview", change, { token });
  const response = await fetch("/dev/billing-preview", {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(change),
  });
  if (!response.ok) throw new Error("Developer preview authorization is unavailable.");
}

export function BillingContent({ paywall = false, trialOption, previewShortcut }: { paywall?: boolean; trialOption?: ReactNode; previewShortcut?: ReturnType<typeof useDevShortcut> }) {
  const { session } = useAuth();
  const { status, access, refresh } = useSubscription();
  const { theme, styles: g } = useAppTheme();
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [storeActive, setStoreActive] = useState(false);
  const mounted = useRef(true);
  const locked = useRef(false);
  const userId = access?.billingId ?? "";
  const paid = status === "active" && access?.subscriptionActive === true;
  const unavailable = billingUnavailableReason();
  const testMode = billingTestMode();
  const [policy, setPolicy] = useState<"terms" | "privacy">();
  const panelShortcut = useDevShortcut(!previewShortcut);
  const shortcut = previewShortcut ?? panelShortcut;
  const previewMode = shortcut.open;
  const [managePreview, setManagePreview] = useState(false);
  const previewing = previewMode || !!access?.previewPlan;
  const previewPurchase = async (plan: "monthly" | "annual") => {
    if (!session || locked.current) return;
    locked.current = true;
    setBusy(true);
    setMessage("");
    try {
      const current = await refreshSession(session);
      if (!current) throw new Error("Sign in again to preview a subscription.");
      await submitPreview(current.idToken, { plan });
      const verified = await refresh(true);
      if (mounted.current) setMessage(verified?.previewPlan === plan
        ? "Thank you! Your subscription is active." : "Could not confirm access. Try again.");
    } catch (error) {
      if (mounted.current) setMessage(userError(error, "Could not complete the subscription request. Please try again."));
    } finally {
      locked.current = false;
      if (mounted.current) setBusy(false);
    }
  };
  const displayingPaid = paid && (!previewMode || !!access?.previewPlan);
  const updatePreview = async (action: "cancel" | "end") => {
    if (!session || locked.current) return;
    locked.current = true;
    setBusy(true);
    setMessage("");
    try {
      const current = await refreshSession(session);
      if (!current) throw new Error("Sign in again to update your subscription.");
      await submitPreview(current.idToken, { action });
      await refresh(true);
      if (action === "end") {
        shortcut.close();
        setManagePreview(false);
      }
    } catch (error) {
      setMessage(userError(error, "Could not update your subscription. Try again."));
    } finally {
      locked.current = false;
      setBusy(false);
    }
  };
  const run = useCallback(
    async (
      operation: "load" | "purchase" | "recover" | "manage",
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
        if (operation === "purchase" && item && !unavailable) {
          await refresh(true); // Capture verified refunds before a new purchase replaces the current transaction.
          await buyPackage(userId, item);
        }
        if (operation === "manage" && testMode && !unavailable) await manageBilling(userId);
        if (operation === "recover" && !unavailable)
          await reconcileBilling(userId, true);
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
    [userId, unavailable, refresh, testMode],
  );
  useEffect(() => {
    mounted.current = true;
    void Promise.resolve().then(() => {
      if (mounted.current && !previewing && !unavailable) return run("load");
    });
    return () => {
      mounted.current = false;
    };
  }, [run, previewing, unavailable]);
  return (
    <View style={g.stack} {...shortcut.tapProps}>
      {!previewing && testMode === "test-store" && !unavailable && (
        <Text style={g.eyebrow}>RevenueCat Test Store · No real charges</Text>
      )}
      {!previewing && testMode === "store-sandbox" && !unavailable && (
        <Text style={g.caption}>
          Use an Apple sandbox or Google Play license tester account for test purchases.
        </Text>
      )}
      {displayingPaid ? (
        <Text style={g.sectionHeading}>{access?.previewPlan ? `Subscription active · ${access.previewPlan === "monthly" ? "Monthly" : "Annual"}` : "Subscription active"}</Text>
      ) : (
        <>
          {subscriptionPlans.map((plan) => {
            const item = packageForPlan(packages, plan);
            return (
              <View key={plan.id} style={g.planOption} {...shortcut.tapProps}>
                <Text style={g.sectionHeading}>{plan.title}</Text>
                <Text style={g.heading}>
                  {item?.product.priceString ?? plan.price}
                  <Text style={g.body}> / {plan.period}</Text>
                </Text>
                <ActionButton
                  variant="primary"
                  disabled={
                    busy || status === "loading" || (previewing ? !session : (!userId || !!unavailable || !item || storeActive))
                  }
                  onPress={() => {
                    if (previewing) void previewPurchase(plan.id);
                    else if (item) void run("purchase", item);
                  }}
                >
                  Choose {plan.id}
                </ActionButton>
              </View>
            );
          })}
          {trialOption}
          <View style={{ gap: 4 }}>
          <Text style={g.caption}>
            Paid plans renew automatically until canceled in the App Store or Google Play.
          </Text>
          {!previewing && storeActive && (
            <Text style={g.caption}>
              A purchase was found and is being checked automatically.
            </Text>
          )}
          {!previewing && unavailable && <Text style={g.caption}>{unavailable}</Text>}
          {!previewing && !unavailable && !busy && packages.length === 0 && (
            <Text style={g.caption}>
              Plans are not available yet. Please try again later.
            </Text>
          )}
          </View>
        </>
      )}
      {!!access?.previewPlan && <ActionButton variant="quiet" disabled={busy}
        onPress={() => setManagePreview(previous => !previous)}>Manage subscription</ActionButton>}
      {!!access?.previewPlan && managePreview && <>
        <Text style={g.caption}>{access.previewCanceled
          ? "Renewal canceled. Access continues through the end of the billing period."
          : `Your ${access.previewPlan === "monthly" ? "monthly" : "annual"} subscription renews automatically.`}</Text>
        {!access.previewCanceled && <ActionButton disabled={busy} onPress={() => { void updatePreview("cancel"); }}>
          Cancel renewal
        </ActionButton>}
        <ActionButton variant="quiet" disabled={busy} onPress={() => { void updatePreview("end"); }}>End preview</ActionButton>
      </>}
      {!previewing && !!testMode && paid && !unavailable && <ActionButton disabled={busy} onPress={() => void run("manage")}>Manage test subscription</ActionButton>}
      {!previewing && !testMode && (paid || access?.billingStore || access?.refundPolicyLimited) && (
        <StoreBillingActions access={access} disabled={busy} />
      )}
      {!previewing && !testMode && !paid && !access?.billingStore && !access?.refundPolicyLimited && <Text style={g.caption}>
        Refund requests for the latest payment are intended for the first 48 hours through your store. Three verified refunds in 12 months end the discretionary refund window. Store refund rights remain available.
      </Text>}
      {!previewing && !userId && !unavailable && (
        <Text style={g.caption}>
          Checking your account before loading purchases…
        </Text>
      )}
      {!paywall && <View style={{ flexDirection: "row", gap: theme.spacing.md, flexWrap: "wrap" }}>
        <Text accessibilityRole="link" onPress={() => setPolicy("terms")} style={g.linkText}>Terms of Service</Text>
        <Text accessibilityRole="link" onPress={() => setPolicy("privacy")} style={g.linkText}>Privacy Policy</Text>
      </View>}
      {!paywall && policy && <HistoryModal visible onRequestClose={() => setPolicy(undefined)}>
        <LegalViewer terms={policy === "terms"} onBack={() => setPolicy(undefined)} />
      </HistoryModal>}
      {busy && <ActivityIndicator color={theme.colors.primaryAction} accessibilityLabel="Loading subscription" />}
      {!!message && (
        <Text accessibilityLiveRegion="polite" style={g.body}>
          {message}
        </Text>
      )}
    </View>
  );
}
