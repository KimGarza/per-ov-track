import { reportError } from "../services/diagnostics";
import {
  cacheOffline,
  readOffline,
  deviceId,
  clearOffline,
} from "@/src/services/offlineAccess";
import { refreshSession, decodeProfile } from "@/src/services/auth";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  billingUnavailableReason,
  billingTestMode,
  reconcileBilling,
} from "../services/billing";
import { AppState } from "react-native";
import { useAuth } from "./AuthProvider";
import { ApiError, apiGet, apiPost } from "@/src/services/api";
import { usesLocalBillingSimulation } from "@/src/services/developmentAccess";
import {
  resolveSubscriptionAccess,
  hasFreeAccess,
  type AccessStatus,
} from "@/src/services/subscriptionAccess";
export type { AccessStatus } from "@/src/services/subscriptionAccess";
type Status = "loading" | "active" | "locked" | "error";
const Context = createContext<{
  status: Status;
  access: AccessStatus | null;
  canEnter: boolean;
  verificationIssue: string | null;
  refresh: (fresh?: boolean) => Promise<AccessStatus | null>;
  chooseLater: () => Promise<void>;
} | null>(null);
export function useSubscription() {
  const context = useContext(Context);
  if (!context) throw new Error("SubscriptionProvider missing");
  return context;
}
export function SubscriptionProvider({ children }: { children: ReactNode }) {
  const { session, termsAccepted, requireTerms } = useAuth();
  const sessionFamily = session ? decodeProfile(session.idToken).origin_jti : undefined;
  const [status, setStatus] = useState<Status>("loading");
  const [verificationIssue, setVerificationIssue] = useState<string | null>(null);
  const [access, setAccess] = useState<AccessStatus | null>(null);
  const [previewFamily, setPreviewFamily] = useState<string>();
  const request = useRef(0);
  const expiryVersion = useRef(0);
  const expiryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<AccessStatus | null> | null>(null);
  const checkedStore = useRef<string | null>(null);
  const verify = useCallback(async () => {
    const id = ++request.current;
    if (!session) return null;
    const start = performance.now();
    const sub = decodeProfile(session.idToken).sub;
    try {
      const device = await deviceId();
      const currentSession = await refreshSession(session);
      if (!currentSession)
        throw new ApiError(401, "http", "Sign in again to check access.");
      const billingStatus = usesLocalBillingSimulation() ? "/billing/dev-trial" : "/billing/status";
      const billingQuery = billingStatus + "?device=" + encodeURIComponent(device) +
        (billingTestMode() === "test-store" ? "&testStoreSdk=1" : "");
      let result = await resolveSubscriptionAccess(currentSession.idToken, () =>
        apiGet<AccessStatus>(billingQuery, {
          token: currentSession.idToken,
        }),
      );
      if (!result || id !== request.current) return null;
      if (
        !result.subscriptionActive &&
        result.billingId &&
        checkedStore.current !== result.billingId &&
        !billingUnavailableReason(result.testStoreSdkKey)
      ) {
        checkedStore.current = result.billingId;
        const store = await reconcileBilling(result.billingId, false, result.testStoreSdkKey).catch(
          (error) => {
            reportError("purchase-recognition", error);
            return null;
          },
        );
        if (id !== request.current) return null;
        if (store?.entitlements.active.premium)
          result = await apiGet<AccessStatus>(
            billingQuery,
            { token: currentSession.idToken },
          );
      }
      if (!result || id !== request.current) return null;
      // Use the server clock plus elapsed monotonic time, not the device wall clock.
      const remaining =
        Date.parse(result.expiresAt ?? "") -
        Date.parse(result.serverNow ?? new Date().toISOString()) -
        (performance.now() - start);
      const active =
        result.active === true && !result.billingVerificationUnavailable &&
        Number.isFinite(remaining) && remaining > 0;
      const verified = { ...result, active };
      const deadline = performance.now() + remaining;
      // Cache failure must not turn a verified online result into an access failure.
      await cacheOffline(
        sub,
        verified.offline,
        () => id === request.current,
      ).catch((error) => reportError("offline-authorization-cache", error));
      if (id !== request.current) return null;
      if (verified.termsAccepted === false) requireTerms?.(verified.termsUpdateRequired === true);
      const stillActive = active && deadline > performance.now();
      verified.active = stillActive;
      if (expiryTimer.current) clearTimeout(expiryTimer.current);
      setPreviewFamily(verified.previewPlan ? sessionFamily : undefined);
      setAccess(verified);
      setVerificationIssue(verified.billingVerificationUnavailable ? verified.billingDiagnostic ?? "Backend billing verification unavailable" : null);
      setStatus(stillActive ? "active" : verified.billingVerificationUnavailable ? "error" : "locked");
      if (stillActive) {
        const validity = ++expiryVersion.current;
        const expire = () => {
          if (validity !== expiryVersion.current) return;
          const left = deadline - performance.now();
          if (left > 0) {
            expiryTimer.current = setTimeout(
              expire,
              Math.min(left, 2147483647),
            );
            return;
          }
          setStatus("locked");
          setAccess((current) =>
            current ? { ...current, active: false } : current,
          );
        };
        expiryTimer.current = setTimeout(
          expire,
          Math.min(remaining, 2147483647),
        );
      }
      return verified;
    } catch (error) {
      reportError("subscription-verification", error);
      if (id !== request.current) return null;
      const offline = error instanceof ApiError && error.reason === "network";
      const cached = offline
        ? await readOffline(sub).catch((failure) => {
            reportError("offline-authorization-cache", failure);
            return null;
          })
        : null;
      if (id !== request.current) return null;
      if (cached) {
        setAccess(cached);
        setVerificationIssue(null);
        setStatus("active");
        if (expiryTimer.current) clearTimeout(expiryTimer.current);
        const validity = ++expiryVersion.current;
        expiryTimer.current = setTimeout(
          () => {
            if (validity !== expiryVersion.current) return;
            setStatus("locked");
            setAccess(null);
          },
          Math.max(0, Date.parse(cached.expiresAt!) - Date.now()),
        );
        return cached;
      }
      expiryVersion.current++;
      if (expiryTimer.current) clearTimeout(expiryTimer.current);
      if (error instanceof ApiError && (error.status === 401 || error.status === 403))
        void clearOffline(sub).catch(() => {});
      setStatus("error");
      setVerificationIssue(error instanceof ApiError ? `Access API: ${error.reason}${error.status == null ? "" : ` (HTTP ${error.status})`}` : "Access verification failed before a response was received");
      setAccess(null);
      return null;
    }
  }, [session, requireTerms, sessionFamily]);
  const refresh = useCallback(
    function refreshAccess(fresh = false): Promise<AccessStatus | null> {
      if (inFlight.current)
        return fresh
          ? inFlight.current.then(() => refreshAccess())
          : inFlight.current;
      const next = verify().finally(() => {
        if (inFlight.current === next) inFlight.current = null;
      });
      inFlight.current = next;
      return next;
    },
    [verify],
  );
  const chooseLater = useCallback(async () => {
    if (!session) throw new Error("Sign in to continue.");
    try {
      const path = usesLocalBillingSimulation() ? "/billing/dev-trial" : "/billing/choose-later";
      await apiPost(path, {}, { token: session.idToken });
    } catch (error) {
      if (error instanceof ApiError && error.status === 402) await refresh(true);
      throw error;
    }
    const result = await refresh(true);
    if (!result?.active || !result.planPromptSeen)
      throw new Error("Free access could not be confirmed. Please try again.");
  }, [session, refresh]);
  const invalidate = useCallback(() => {
    request.current++;
  }, []);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) return refresh();
    });
    const interval = setInterval(() => {
      if (AppState.currentState === "active") void refresh();
    }, 60000);
    const listener = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void refresh();
      }
    });
    return () => {
      active = false;
      invalidate();
      inFlight.current = null;
      clearInterval(interval);
      listener.remove();
    };
  }, [refresh, invalidate, termsAccepted]);
  useEffect(
    () => () => {
      expiryVersion.current++;
      if (expiryTimer.current) clearTimeout(expiryTimer.current);
    },
    [],
  );
  const stalePreview = !!access?.previewPlan && (!sessionFamily || sessionFamily !== previewFamily);
  const visibleAccess = stalePreview ? null : access;
  const visibleStatus = stalePreview ? "loading" : status;
  const canEnter =
    visibleStatus === "active" &&
    !(hasFreeAccess(visibleAccess) && !visibleAccess?.planPromptSeen);
  return (
    <Context.Provider
      value={{ status: visibleStatus, access: visibleAccess, canEnter, verificationIssue: stalePreview ? null : verificationIssue, refresh, chooseLater }}
    >
      {children}
    </Context.Provider>
  );
}
