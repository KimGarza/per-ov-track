import { rejectSession } from "../services/api";
import { addNetworkStateListener } from "expo-network";
import { reportError } from "../services/diagnostics";
import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useCallback,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { refreshSession } from "../services/auth";
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useAuth } from "./AuthProvider";
import { useSubscription } from "./SubscriptionProvider";
import {
  load,
  takeFault,
  removeAccountStore,
  migrate,
  migrateDraft,
  edit,
  subscribe,
  synchronize,
  resolveConflict,
  resetOnline,
  visible,
  SyncError,
  type DraftCommit,
  type Store,
  type Value,
  type Updates,
} from "../services/sync/engine";
import { changedDates, entryForDay } from "../services/cycleSync";
import { emptyCycleData, readCycleData } from "@/utils/cycle";
export type RetryResult = {
  outcome: "success" | "failed" | "skipped";
  message?: string;
};
const Context = createContext<{
  store: Store | null;
  status: string;
  error: string;
  write: (updates: Updates, commit?: DraftCommit) => Promise<void>;
  retry: () => Promise<RetryResult>;
  resolve: (key: string, choice: "local" | "remote") => Promise<void>;
  reset: (range: unknown) => Promise<void>;
} | null>(null);
export function useSync() {
  const c = useContext(Context);
  if (!c) throw new Error("SyncProvider missing");
  return c;
}
export function SyncProvider({ children }: { children: ReactNode }) {
  const { profile, session, termsAccepted, requireTerms } = useAuth();
  const { canEnter, access } = useSubscription();
  const canSync = termsAccepted && (canEnter || access?.active === true);
  const account = profile?.sub;
  const [snapshot, setSnapshot] = useState<{ account?: string; store: Store | null }>(),
    [status, setStatus] = useState("loading"),
    [error, setError] = useState("");
  const ownsSnapshot = !!account && !!snapshot && snapshot.account === account;
  const store = ownsSnapshot ? snapshot.store : null;
  const setStore = useCallback((next: Store | null) => setSnapshot({ account, store: next }), [account]);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryLatest = useRef<() => Promise<RetryResult>>(async () => ({
    outcome: "skipped",
  }));
  const generation = useRef(0),
    failureCount = useRef(0),
    busy = useRef(false);
  const storeRef = useRef(store);
  useEffect(() => {
    storeRef.current = store;
  }, [store]);
  const initializeRef = useRef<() => Promise<boolean>>(async () => false);
  const base = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, "");
  useLayoutEffect(() => {
    let active = true;
    const lifecycle = generation;
    const attempt = ++lifecycle.current;
    busy.current = false;
    failureCount.current = 0;
    storeRef.current = null;
    const read = async () => {
      if (account) {
        const s = await load(account);
        if (active) setStore(s);
      }
    };
    const importSupport = async (s: Store) => {
      if (!account) return s;
      const key = "crimson.support-draft." + account;
      const raw = await AsyncStorage.getItem(key).catch(() => null);
      if (!raw) return s;
      let value;
      try {
        value = JSON.parse(raw);
      } catch {
        return s;
      }
      if (
        typeof value.message !== "string" ||
        typeof value.category !== "string" ||
        typeof value.operationId !== "string"
      )
        return s;
      const migrated = await migrateDraft(account, "support", value, {});
      await AsyncStorage.removeItem(key).catch(() => {});
      return migrated;
    };
    const initialize = async () => {
      if (!active || !account) return false;
      setStore(null);
      setError("");
      setStatus("loading");
      try {
        let existing = await load(account);
        if (
          existing.hydrated ||
          existing.pending.length ||
          Object.keys(existing.documents).length ||
          Object.keys(existing.drafts ?? {}).length
        ) {
          existing = await importSupport(existing);
          if (active) {
            setStore(existing);
            storeRef.current = existing;
            setStatus(
              Object.keys(existing.conflicts).length
                ? "conflict"
                : existing.pending.some(operation => operation.blocked)
                  ? "action required"
                : existing.pending.length
                  ? "pending"
                  : "synced",
            );
          }
          return active;
        }
        const updates: Record<string, Value> = {};
        const legacyIds: Record<string, string> = {};
        const raw = await AsyncStorage.getItem(
          `crimson-rhythm:cycle-data:v1:${account}`,
        );
        const data = raw ? readCycleData(raw) : emptyCycleData();
        for (const date of changedDates(emptyCycleData(), data))
          updates["day:" + date] = JSON.parse(
            JSON.stringify(entryForDay(data, date)),
          );
        const settings = await AsyncStorage.getItem(
          `crimson-rhythm:cycle-onboarding:v1:${account}`,
        );
        if (settings) updates.settings = JSON.parse(settings);
        const legacyQueue = await AsyncStorage.getItem(
          `crimson-rhythm:sync:v1:${account}`,
        );
        if (legacyQueue) {
          for (const op of JSON.parse(legacyQueue).pending ?? []) {
            legacyIds["day:" + op.entry.date] = op.mutationId;
            updates["day:" + op.entry.date] = op.entry.deleted
              ? null
              : op.entry;
          }
        }
        const theme = await AsyncStorage.getItem(
          `crimson-rhythm:theme:v1:${account}`,
        );
        if (theme) updates.theme = { name: theme };
        const s = await importSupport(
          await migrate(account, updates, legacyIds),
        );
        await AsyncStorage.multiRemove([
          `crimson-rhythm:cycle-data:v1:${account}`,
          `crimson-rhythm:cycle-onboarding:v1:${account}`,
          `crimson-rhythm:cycle-onboarding:v1:${account}:pending`,
          `crimson-rhythm:sync:v1:${account}`,
        ]);
        if (active) {
          setStore(s);
          setStatus(s.lastSync && !s.pending.length ? "synced" : "pending");
          storeRef.current = s;
        }
        return active;
      } catch (e) {
        reportError("store-initialize", e);
        if (active) {
          setError("Could not retrieve your saved data. Please try again.");
          setStatus("action required");
        }
        return false;
      }
    };
    initializeRef.current = initialize;
    void Promise.resolve().then(initialize);
    const unsubscribe = account
      ? subscribe(account, () => {
          void read().catch((error) => reportError("store-refresh", error));
        })
      : () => {};
    return () => {
      active = false;
      if (lifecycle.current === attempt) lifecycle.current++;
      unsubscribe();
    };
  }, [account, setStore]);
  const retry = useCallback(async () => {
    if (!account || !session || !base || !canSync || busy.current)
      return { outcome: "skipped" as const };
    const attempt = generation.current;
    if (!storeRef.current && !(await initializeRef.current()))
      return {
        outcome: "failed" as const,
        message: "Saved records could not be loaded.",
      };
    if (attempt !== generation.current || busy.current) return { outcome: "skipped" as const };
    busy.current = true;
    setStatus("syncing");
    try {
      let s: Store;
      try {
        s = await synchronize(
          account,
          base,
          session.idToken,
          () => attempt === generation.current,
        );
      } catch (e) {
        if (!(e instanceof SyncError) || e.status !== 401) throw e;
        const expired = { ...session, expiresAt: 0 };
        let renewed;
        if (takeFault(account, "reject")) renewed = null;
        else if (takeFault(account, "timeout")) renewed = expired;
        else if (takeFault(account, "concurrent")) {
          const attempts = await Promise.all([refreshSession(expired), refreshSession(expired)]);
          renewed = attempts[0];
        } else renewed = await refreshSession(expired);
        if (!renewed && attempt === generation.current) rejectSession(session.idToken);
        if (renewed === expired) throw new SyncError(null, "Refresh delayed. Saved locally.");
        if (!renewed || renewed.idToken === session.idToken)
          throw new SyncError(
            401,
            "Sign in again to sync. Your device changes are preserved.",
          );
        s = await synchronize(
          account,
          base,
          renewed.idToken,
          () => attempt === generation.current,
        );
      }
      if (attempt === generation.current) {
        setStore(s);
        setError("");
        setStatus(
          Object.keys(s.conflicts).length
            ? "conflict"
            : s.pending.some(operation => operation.blocked)
              ? "action required"
            : s.pending.length
              ? "pending"
              : "synced",
        );
        failureCount.current = 0;
      }
      return { outcome: "success" as const };
    } catch (e) {
      if (attempt === generation.current) {
        if (e instanceof SyncError && e.status === 403 && "code" in e) {
          if (e.code === "ACCOUNT_DELETED") {
            rejectSession(session.idToken);
            await removeAccountStore(account).catch(() => reportError("deleted-account-storage", Error("Cleanup failed")));
          } else if (e.code === "TERMS_REQUIRED") requireTerms(true);
        }
        if (attempt !== generation.current) return { outcome: "skipped" as const };
        reportError(
          "sync-worker",
          e,
          e instanceof SyncError ? { status: e.status } : {},
        );
        setError(
          "Could not update your account right now. Your saved device data is kept.",
        );
        setStatus(
          e instanceof SyncError && e.status === null
            ? "saved locally"
            : "action required",
        );
        failureCount.current++;
        if (
          !(e instanceof SyncError) ||
          e.status === null ||
          e.status === 429 ||
          (e.status ?? 0) >= 500
        ) {
          if (retryTimer.current) clearTimeout(retryTimer.current);
          retryTimer.current = setTimeout(
            () => {
              void retryLatest.current();
            },
            Math.min(60000, 1000 * 2 ** Math.min(failureCount.current, 6)) *
              (0.5 + Math.random() * 0.5),
          );
        }
      }
      return {
        outcome: "failed" as const,
        message: e instanceof Error ? e.message : "Sync unavailable",
      };
    } finally {
      if (attempt === generation.current) busy.current = false;
    }
  }, [account, session, base, canSync, requireTerms, setStore]);
  useEffect(() => {
    retryLatest.current = retry;
  }, [retry]);
  useEffect(
    () => () => {
      if (retryTimer.current) clearTimeout(retryTimer.current);
    },
    [account],
  );
  const loaded = !!store;
  const pendingCount = store?.pending.length;
  const installation = store?.device;
  useEffect(() => {
    if (!loaded || !account || !canSync) return;
    const delay = Math.min(
      60000,
      failureCount.current
        ? 1000 * 2 ** Math.min(failureCount.current, 6) + Math.random() * 1000
        : 800,
    );
    const timer = setTimeout(() => {
      void retry();
    }, delay);
    const foreground = AppState.addEventListener("change", (s) => {
      if (s === "active") void retry();
    });
    const reconnect = addNetworkStateListener((state) => {
      if (state.isConnected && state.isInternetReachable !== false)
        void retry();
    });
    const interval = setInterval(() => {
      if (AppState.currentState === "active") void retry();
    }, 60000);
    return () => {
      clearTimeout(timer);
      reconnect.remove();
      clearInterval(interval);
      foreground.remove();
    };
    // Trigger once per edit/queue change; successful reconciliation must not create a polling loop.
  }, [account, canSync, loaded, pendingCount, installation, retry]);
  const write = useCallback(
    async (updates: Updates, commit?: DraftCommit) => {
      if (!canEnter) throw new Error("Tracking requires active access.");
      if (!account) throw new Error("Account unavailable");
      const attempt = generation.current;
      try {
        const s = await edit(account, updates, commit);
        if (attempt !== generation.current) return;
        setStore(s);
        setStatus("pending");
        setError("");
        void retry();
      } catch (e) {
        reportError("store-write", e);
        if (attempt === generation.current) {
          setStatus("action required");
          setError("Could not save changes on this device. Please try again.");
        }
        throw e;
      }
    },
    [account, retry, canEnter, setStore],
  );
  const resolve = useCallback(
    async (key: string, choice: "local" | "remote") => {
      if (!canEnter) throw new Error("Tracking requires active access.");
      if (!account) return;
      const attempt = generation.current;
      await resolveConflict(account, key, choice);
      const s = await load(account);
      if (attempt !== generation.current) return;
      setStore(s);
      void retry();
    },
    [account, retry, canEnter, setStore],
  );
  const reset = useCallback(
    async (range: unknown) => {
      if (!account || !session || !base || !canEnter)
        throw new Error("Internet and account access are required.");
      const attempt = generation.current;
      const s = await resetOnline(
        account,
        base,
        session.idToken,
        range,
        () => attempt === generation.current,
      );
      if (attempt === generation.current) setStore(s);
    },
    [account, session, base, canEnter, setStore],
  );
  return (
    <Context.Provider
      value={{ store, status: ownsSnapshot ? status : "loading", error: ownsSnapshot ? error : "", write, retry, resolve, reset }}
    >
      {children}
    </Context.Provider>
  );
}
export { visible };
