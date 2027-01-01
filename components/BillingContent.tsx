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
import type { AccessStatus } from "@/src/services/subscriptionAccess";
import { useSubscription } from "@/src/providers/SubscriptionProvider";
import {
  billingTestMode,
  billingUnavailableReason,
  billingUnavailableReasons,
  buyPackage,
  loadBilling,
  manageBilling,
  reconcileBilling,
  type BillingTrace,
} from "@/src/services/billing";
import { packageForPlan, plansForPlatform, planUnavailableReasons } from "@/utils/billingPlans";
import { Text } from "./Themed";
import { useAppTheme } from "./ThemeProvider";
import { ActionButton } from "./ActionButton";
import { StoreBillingActions } from "./StoreBillingActions";
type CheckoutStep = { name: string; state: "waiting" | "ok" | "failed"; started: number; finished?: number; detail?: string };
export function checkoutAccessIssue(result: AccessStatus | null, previewPlan?: "monthly" | "annual"): string | undefined {
  if (!result) return "ACCESS_NO_RESPONSE: subscription status could not be verified";
  if (result.billingVerificationUnavailable) return result.billingDiagnostic ?? "BILLING_VERIFICATION_UNAVAILABLE";
  if (previewPlan && result.previewPlan !== previewPlan) return "PREVIEW_PLAN_NOT_CONFIRMED";
  if (!result.subscriptionActive) return result.billingDiagnostic ?? "SUBSCRIPTION_NOT_ACTIVE";
  if (!result.active) return "ACCESS_NOT_ACTIVE: expiration or server validity check failed";
  if (result.termsAccepted === false) return "TERMS_REQUIRED: accept terms to enter the app";
  return undefined;
}
function safePurchaseError(error: unknown) {
  if (error instanceof ApiError) return `Access API: ${error.reason} (HTTP ${error.status ?? "none"})`;
  const code = error && typeof error === "object" && "code" in error ? String(error.code) : "";
  return /^\d{1,5}$/.test(code) ? `Store error code ${code}` : "Request failed before confirmation";
}
export function BillingContent({ paywall = false, trialOption, previewShortcut }: { paywall?: boolean; trialOption?: ReactNode; previewShortcut?: ReturnType<typeof useDevShortcut> }) {
  const { session } = useAuth();
  const { status, access, refresh, verificationIssue, canEnter } = useSubscription();
  const { name: themeName, theme, styles: g } = useAppTheme();
  const [packages, setPackages] = useState<PurchasesPackage[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [storeActive, setStoreActive] = useState(false);
  const [confirmedIdentity, setConfirmedIdentity] = useState<string>();
  const [steps, setSteps] = useState<CheckoutStep[]>([]);
  const [showTrace, setShowTrace] = useState(false);
  const [clock, setClock] = useState(0);
  const trace = useCallback<BillingTrace>((name, state, detail) => {
    const now = Date.now();
    setSteps(previous => {
      const index = previous.findIndex(step => step.name === name);
      const step: CheckoutStep = { name, state, started: state === "waiting" || index < 0 ? now : previous[index].started,
        finished: state === "waiting" ? undefined : now, detail };
      return index < 0 ? [...previous, step] : previous.map((old, i) => i === index ? step : old);
    });
    setClock(now);
  }, []);
  const failTrace = useCallback((detail: string) => {
    const now = Date.now();
    setSteps(previous => {
      const waiting = previous.findLastIndex(step => step.state === "waiting");
      return waiting < 0 ? [...previous, { name: "Finish checkout", state: "failed", started: now, finished: now, detail }]
        : previous.map((step, i) => i === waiting ? { ...step, state: "failed", finished: now, detail } : step);
    });
  }, []);
  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => setClock(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [busy]);
  const [storeIssue, setStoreIssue] = useState<string | null>(null);
  const [loadedIdentity, setLoadedIdentity] = useState<string | null>(null);
  const showDiagnostics = ["dev", "stage"].includes(process.env.EXPO_PUBLIC_APP_ENV ?? "");
  const mounted = useRef(true);
  const locked = useRef(false);
  const userId = access?.billingId ?? "";
  const currentPackages = loadedIdentity === userId ? packages : [];
  const currentStoreActive = (loadedIdentity === userId && storeActive) || (!!userId && confirmedIdentity === userId);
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
  const accessTrace = (verified: AccessStatus | null, plan?: "monthly" | "annual") => {
    const issue = checkoutAccessIssue(verified, plan);
    trace("Verify AWS subscription and expiration", issue ? "failed" : "ok", issue);
    trace("Apply access and allow paywall to close", issue ? "failed" : "ok", issue ?? "Server granted active subscription access");
  };
  const previewPurchase = async (plan: "monthly" | "annual") => {
    if (!session || locked.current) return;
    locked.current = true;
    setBusy(true);
    setMessage("");
    setSteps([]);
    setShowTrace(true);
    trace("Select " + plan + " · simulated purchase", "ok");
    try {
      trace("Refresh authenticated AWS session", "waiting");
      const current = await refreshSession(session);
      if (!current) throw new Error("Sign in again to preview a subscription.");
      trace("Refresh authenticated AWS session", "ok");
      trace("Create session-only subscription (no store charge)", "waiting");
      await apiPost("/billing/dev-preview", { plan }, { token: current.idToken });
      trace("Create session-only subscription (no store charge)", "ok");
      trace("Verify AWS subscription and expiration", "waiting");
      const verified = await refresh(true);
      accessTrace(verified, plan);
      if (mounted.current) setMessage(verified?.previewPlan === plan
        ? "Thank you! Your subscription is active." : "Could not confirm access. Try again.");
    } catch (error) {
      failTrace(safePurchaseError(error));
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
      if (operation !== "load") {
        setSteps([]);
        setShowTrace(true);
        trace(operation === "purchase" ? "Select store plan" : operation === "recover" ? "Restore existing purchase" : "Manage store subscription", "ok", item ? item.product.identifier : undefined);
      }
      try {
        if (operation === "purchase" && item && !unavailable) {
          trace("Check existing AWS subscription before checkout", "waiting");
          const prior = await refresh(true); // Verify any existing purchase before opening checkout.
          trace("Check existing AWS subscription before checkout", prior ? "ok" : "failed", prior ? undefined : "Access API returned no result");
          if (prior?.subscriptionActive) {
            const issue = checkoutAccessIssue(prior);
            trace("Apply access and allow paywall to close", issue ? "failed" : "ok", issue);
            if (mounted.current) setMessage("Your subscription is active.");
            return;
          }
          await buyPackage(userId, item, testStoreSdkKey, trace);
          // A successful checkout must never be repeated just because verification failed.
          if (mounted.current) setConfirmedIdentity(userId);
        }
        if (operation === "manage" && testMode && !unavailable) await manageBilling(userId, testStoreSdkKey);
        if (operation === "recover" && !unavailable) {
          trace("Restore existing store receipt", "waiting");
          await reconcileBilling(userId, true, testStoreSdkKey);
          trace("Restore existing store receipt", "ok");
        }
        // Only server verification can unlock tracking, including after a test purchase.
        if (operation !== "load") trace("Verify AWS subscription and expiration", "waiting");
        const verified = await refresh(operation !== "load");
        if (!mounted.current) return;
        if (operation !== "load" || verified?.subscriptionActive) {
          const issue = checkoutAccessIssue(verified);
          trace("Verify AWS subscription and expiration", issue ? "failed" : "ok", issue);
          trace("Apply access and allow paywall to close", issue ? "failed" : "ok", issue);
        }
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
          const result = await loadBilling(userId, testStoreSdkKey, operation === "load" ? trace : undefined);
          if (operation === "load") {
            for (const plan of plansForPlatform(Platform.OS, testMode)) {
              const reason = planUnavailableReasons(result.packages, plan);
              trace("Validate " + plan.id + " product and price", reason.length ? "failed" : "ok", reason.join("; ") || undefined);
            }
          }
          if (mounted.current) {
            setPackages(result.packages);
            setLoadedIdentity(userId);
            setStoreActive(!!result.customerInfo.entitlements.active.premium);
            if (result.customerInfo.entitlements.active.premium && !verified?.subscriptionActive) {
              const issue = checkoutAccessIssue(verified);
              trace("Verify AWS subscription and expiration", "failed", issue);
              trace("Apply access and allow paywall to close", "failed", issue);
            }
          }
        }
      } catch (error) {
        if (operation === "purchase" && error && typeof error === "object" && "code" in error && String(error.code) === "6") {
          // The store already owns this product. Reconcile the existing receipt, never buy it again.
          try {
            setConfirmedIdentity(userId);
            trace("Restore existing store receipt", "waiting");
            await reconcileBilling(userId, true, testStoreSdkKey);
            trace("Restore existing store receipt", "ok");
            trace("Verify AWS subscription and expiration", "waiting");
            const verified = await refresh(true);
            const issue = checkoutAccessIssue(verified);
            trace("Verify AWS subscription and expiration", issue ? "failed" : "ok", issue);
            trace("Apply access and allow paywall to close", issue ? "failed" : "ok", issue);
            if (mounted.current) setMessage(verified?.subscriptionActive
              ? "Your subscription is active." : "An existing purchase could not yet be verified. Check your account or restore purchases.");
          } catch (restoreError) {
            failTrace(safePurchaseError(restoreError));
            if (mounted.current) setMessage(userError(restoreError, "Could not restore your existing purchase. Please try again."));
          }
          return;
        }
        failTrace(error && typeof error === "object" && "userCancelled" in error && error.userCancelled
          ? "Checkout canceled; no confirmed purchase" : safePurchaseError(error));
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
    [userId, unavailable, refresh, testMode, testStoreSdkKey, previewing, trace, failTrace],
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
  const purchaseConfirmed = steps.some(step => step.state === "ok" && ["Open checkout and receive store confirmation", "Create session-only subscription (no store charge)", "Restore existing store receipt"].includes(step.name));
  const paywallBlock = paywall && !canEnter && (currentStoreActive || paid || access?.previewPlan || purchaseConfirmed)
    ? verificationIssue ?? checkoutAccessIssue(access, access?.previewPlan) ?? "ACCESS_STATE_NOT_READY: application access has not updated"
    : undefined;
  const traceVisible = showDiagnostics || showTrace;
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
                  <Text style={g.heading}>{!previewing && item && (testMode === "test-store" || item.product.currencyCode !== "USD") ? item.product.priceString : plan.price}</Text>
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
      {(steps.length > 0 || paywallBlock) && <View style={{ gap: 4 }}>
        {!showDiagnostics && <ActionButton variant="quiet" onPress={() => setShowTrace(value => !value)}>
          {showTrace ? "Hide purchase diagnostics" : "Show purchase diagnostics"}
        </ActionButton>}
        {traceVisible && <>
          <Text style={g.sectionHeading}>Purchase progress</Text>
          {steps.map(step => <Text key={step.name} style={[g.caption, step.state === "failed" && g.errorText, step.state === "ok" && { color: themeName === "sanctuary" ? "#90CF91" : "#257342" }]}>
            {step.state === "ok" ? "✓" : step.state === "failed" ? "✗" : "…"} {step.name} · {Math.max(0, ((step.finished ?? clock) - step.started) / 1000).toFixed(1)}s
            {step.detail ? " · " + step.detail : ""}
          </Text>)}
          {!!paywallBlock && <Text accessibilityRole="alert" style={g.errorText}>Paywall remains open: {paywallBlock}</Text>}
          <ActionButton variant="quiet" onPress={() => { void import("expo-clipboard").then(clipboard => clipboard.setStringAsync(
            [...steps.map(step => `${step.state}: ${step.name}${step.detail ? " · " + step.detail : ""}`), paywallBlock ?? ""].filter(Boolean).join("\n")
          )).catch(() => setMessage("Could not copy purchase diagnostics.")); }}>Copy purchase diagnostics</ActionButton>
        </>}
      </View>}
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

