import { HistoryModal } from "./HistoryModal";
import { useAuth } from "@/src/providers/AuthProvider";
import { ApiError, apiPost } from "@/src/services/api";
import { useDevShortcut } from "@/hooks/useDevShortcut";
import { refreshSession } from "@/src/services/auth";
import { userError } from "@/src/services/diagnostics";
import { LegalViewer } from "./LegalPage";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ActivityIndicator, Platform, View } from "react-native";
import type { PurchasesPackage } from "react-native-purchases";
import { useSubscription } from "@/src/providers/SubscriptionProvider";
import {
  billingTestMode,
  billingUnavailableReason,
  billingUnavailableReasons,
  buyPackage,
  loadBilling,
  manageBilling,
  reconcileBilling,
} from "@/src/services/billing";
import { packageForPlan, plansForPlatform, planUnavailableReasons } from "@/utils/billingPlans";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { ActionButton } from "./ActionButton";
import { StoreBillingActions } from "./StoreBillingActions";
export function BillingContent({ paywall = false, trialOption, previewShortcut }: { paywall?: boolean; trialOption?: ReactNode; previewShortcut?: ReturnType<typeof useDevShortcut> }) {
  const { session } = useAuth();
  const { status, access, refresh, verificationIssue } = useSubscription();
  const { theme, styles: g } = useAppTheme();
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [storeActive, setStoreActive] = useState(false);
  const [storeIssue, setStoreIssue] = useState<string | null>(null);
  const [loadedIdentity, setLoadedIdentity] = useState<string | null>(null);
  const showDiagnostics = ["dev", "stage"].includes(process.env.EXPO_PUBLIC_APP_ENV ?? "");
  const mounted = useRef(true);
  const locked = useRef(false);
  const userId = access?.billingId ?? "";
  const currentPackages = loadedIdentity === userId ? packages : [];
  const currentStoreActive = loadedIdentity === userId && storeActive;
  const paid = status === "active" && access?.subscriptionActive === true;
  const testStoreSdkKey = access?.testStoreSdkKey;
  const unavailable = billingUnavailableReason(testStoreSdkKey);
  const testMode = billingTestMode();
  const [policy, setPolicy] = useState<"terms" | "privacy">();
  const panelShortcut = useDevShortcut(!previewShortcut && Platform.OS === "web");
  const shortcut = previewShortcut ?? panelShortcut;
  const automaticPreview = testMode === "session-preview";
  const previewMode = shortcut.open;
  const [managePreview, setManagePreview] = useState(false);
  const previewing = automaticPreview || previewMode || !!access?.previewPlan;
  const previewPurchase = async (plan: "monthly" | "annual") => {
    if (!session || locked.current) return;
    locked.current = true;
    setBusy(true);
    setMessage("");
    try {
      const current = await refreshSession(session);
      if (!current) throw new Error("Sign in again to preview a subscription.");
      await apiPost("/billing/dev-preview", { plan }, { token: current.idToken });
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
      await apiPost("/billing/dev-preview", { action }, { token: current.idToken });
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
      if (locked.current || !userId || previewing) return;
      locked.current = true;
      await Promise.resolve();
      if (!mounted.current) {
        locked.current = false;
        return;
      }
      setBusy(true);
      setMessage("");
      setStoreIssue(null);
      try {
        if (operation === "purchase" && item && !unavailable) {
          const prior = await refresh(true); // Verify any existing purchase before opening checkout.
          if (prior?.subscriptionActive) {
            if (mounted.current) setMessage("Your subscription is active.");
            return;
          }
          await buyPackage(userId, item, testStoreSdkKey);
        }
        if (operation === "manage" && testMode && !unavailable) await manageBilling(userId, testStoreSdkKey);
        if (operation === "recover" && !unavailable)
          await reconcileBilling(userId, true, testStoreSdkKey);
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
          const result = await loadBilling(userId, testStoreSdkKey);
          if (mounted.current) {
            setPackages(result.packages);
            setLoadedIdentity(userId);
            setStoreActive(!!result.customerInfo.entitlements.active.premium);
          }
        }
      } catch (error) {
        if (operation === "purchase" && error && typeof error === "object" && "code" in error && String(error.code) === "6") {
          // The store already owns this product. Reconcile the existing receipt, never buy it again.
          try {
            await reconcileBilling(userId, true, testStoreSdkKey);
            const verified = await refresh(true);
            if (mounted.current) setMessage(verified?.subscriptionActive
              ? "Your subscription is active." : "An existing purchase could not yet be verified. Check your account or restore purchases.");
          } catch (restoreError) {
            if (mounted.current) setMessage(userError(restoreError, "Could not restore your existing purchase. Please try again."));
          }
          return;
        }
        if (mounted.current) {
          const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
          const safeCode = typeof code === "number" || (typeof code === "string" && /^\d{1,5}$/.test(code)) ? ` (code ${code})` : "";
          if (!(error && typeof error === "object" && "userCancelled" in error && error.userCancelled))
            setStoreIssue(error instanceof ApiError ? `${operation}: access API ${error.reason} (${error.status ?? "no HTTP status"})` : `${operation}: RevenueCat/store request failed${safeCode}`);
          if (operation === "load") { setPackages([]); setLoadedIdentity(null); }
        }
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
    [userId, unavailable, refresh, testMode, testStoreSdkKey, previewing],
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
      {previewing && (
        <Text style={g.eyebrow}>Test subscription · No real charges</Text>
      )}
      {!previewing && testMode === "test-store" && !unavailable && (
        <Text style={g.eyebrow}>RevenueCat Test Store · No real charges</Text>
      )}
      {displayingPaid ? (
        <Text style={g.sectionHeading}>{access?.previewPlan ? `Subscription active · ${access.previewPlan === "monthly" ? "Monthly" : "Annual"}` : "Subscription active"}</Text>
      ) : (
        <>
          {plansForPlatform(Platform.OS, testMode).map((plan) => {
            const item = packageForPlan(currentPackages, plan);
            return (
              <View key={plan.id} style={g.planOption} {...shortcut.tapProps}>
                <Text style={g.sectionHeading}>{plan.title}</Text>
                <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "baseline", columnGap: 4 }}>
                  <Text style={g.heading}>{item?.product.priceString ?? plan.price}</Text>
                  <Text style={g.body}>/ {plan.period}</Text>
                </View>
                <ActionButton
                  variant="primary"
                  disabled={
                    busy || status === "loading" || (previewing ? !session : (!userId || !!unavailable || !item || currentStoreActive))
                  }
                  onPress={() => {
                    if (previewing) void previewPurchase(plan.id);
                    else if (item) void run("purchase", item);
                  }}
                >
                  Choose {plan.id}
                </ActionButton>
                {showDiagnostics && !previewing && !busy && !item && !!userId && !unavailable && loadedIdentity === userId && planUnavailableReasons(currentPackages, plan).map(reason => <Text key={reason} style={g.caption}>{reason}</Text>)}
              </View>
            );
          })}
          {trialOption}
          <View style={{ gap: 4 }}>
          <Text style={g.caption}>
            {previewing ? "Test access applies only to your current sign-in session." : "Paid plans renew automatically until canceled in the App Store or Google Play."}
          </Text>
          {!previewing && currentStoreActive && (
            <Text style={g.caption}>
              A purchase was found and is being checked automatically.
            </Text>
          )}
          {!previewing && unavailable && <Text style={g.caption}>{unavailable}</Text>}
          {!previewing && !unavailable && !busy && currentPackages.length === 0 && (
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
      {!access?.previewPlan && !testMode && (paid || access?.billingStore || access?.refundPolicyLimited) && (
        <StoreBillingActions access={access} disabled={busy} />
      )}
      {!previewing && !userId && !unavailable && (
        <Text style={g.caption}>
          Checking your account before loading purchases…
        </Text>
      )}
      {!previewing && !paid && !!userId && !unavailable && (
        <ActionButton variant="quiet" disabled={busy} onPress={() => void run("recover")}>Restore purchases</ActionButton>
      )}
      {showDiagnostics && !previewing && <View style={{ gap: 4 }}>
        <Text style={g.sectionHeading}>Checkout diagnostics</Text>
        {!!verificationIssue && <Text style={g.caption}>{verificationIssue}</Text>}
        {!!access?.billingDiagnostic && access.billingDiagnostic !== verificationIssue && <Text style={g.caption}>{access.billingDiagnostic}</Text>}
        {!userId && <Text style={g.caption}>Verified billing account ID is unavailable.</Text>}
        {billingUnavailableReasons(testStoreSdkKey).map(reason => <Text key={reason} style={g.caption}>{reason}</Text>)}
        {!!storeIssue && <Text style={g.caption}>{storeIssue}</Text>}
        {currentStoreActive && <Text style={g.caption}>Existing store entitlement requires server verification.</Text>}
        {!busy && !!userId && !unavailable && <ActionButton variant="quiet" onPress={() => void run("load")}>Retry loading store plans</ActionButton>}
      </View>}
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

