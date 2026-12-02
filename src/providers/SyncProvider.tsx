import {
  createContext,
  useContext,
  useEffect,
  useCallback,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { refreshSession } from '../services/auth';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAuth } from './AuthProvider';
import { useSubscription } from './SubscriptionProvider';
import {
  load,
  migrate,
  edit,
  subscribe,
  synchronize,
  resolveConflict,
  resetOnline,
  visible,
  SyncError,
  type Store,
  type Value,
  type Updates,
} from '../services/sync/engine';
import { changedDates, entryForDay } from '../services/cycleSync';
import { emptyCycleData, readCycleData } from '@/utils/cycle';
const Context = createContext<{
  store: Store | null;
  status: string;
  error: string;
  write: (updates: Updates) => Promise<void>;
  retry: () => Promise<void>;
  resolve: (key: string, choice: 'local' | 'remote') => Promise<void>;
  reset: (range: unknown) => Promise<void>;
} | null>(null);
export function useSync() {
  const c = useContext(Context);
  if (!c) throw new Error('SyncProvider missing');
  return c;
}
export function SyncProvider({ children }: { children: ReactNode }) {
  const { profile, session } = useAuth();
  const { canEnter } = useSubscription();
  const account = profile?.sub;
  const [store, setStore] = useState<Store | null>(null),
    [status, setStatus] = useState('loading'),
    [error, setError] = useState('');
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const retryLatest = useRef<() => Promise<void>>(async () => {});
  const generation = useRef(0),
    failureCount = useRef(0),
    busy = useRef(false);
  const base = process.env.EXPO_PUBLIC_API_URL?.replace(/\/$/, '');
  useEffect(() => {
    let active = true;
    const lifecycle = generation;
    const attempt = ++lifecycle.current;
    const read = async () => {
      if (account) {
        const s = await load(account);
        if (active) setStore(s);
      }
    };
    void Promise.resolve().then(async () => {
      if (!active) return;
      setStore(null);
      if (!account) return;
      try {
        const updates: Record<string, Value> = {};
        const raw = await AsyncStorage.getItem(
          `crimson-rhythm:cycle-data:v1:${account}`,
        );
        const data = raw ? readCycleData(raw) : emptyCycleData();
        for (const date of changedDates(emptyCycleData(), data))
          updates['day:' + date] = JSON.parse(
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
            updates['day:' + op.entry.date] = op.entry.deleted
              ? null
              : op.entry;
          }
        }
        const theme = await AsyncStorage.getItem(
          `crimson-rhythm:theme:v1:${account}`,
        );
        if (theme) updates.theme = { name: theme };
        const s = await migrate(account, updates);
        await AsyncStorage.multiRemove([
          `crimson-rhythm:cycle-data:v1:${account}`,
          `crimson-rhythm:cycle-onboarding:v1:${account}`,
          `crimson-rhythm:cycle-onboarding:v1:${account}:pending`,
          `crimson-rhythm:sync:v1:${account}`,
        ]);
        if (active) {
          setStore(s);
          setStatus('pending');
        }
      } catch (e) {
        if (active) {
          setError(
            e instanceof Error
              ? e.message
              : 'Saved records could not be loaded',
          );
          setStatus('action required');
        }
      }
    });
    const unsubscribe = account
      ? subscribe(account, () => {
          void read().catch(() => {});
        })
      : () => {};
    return () => {
      active = false;
      if (lifecycle.current === attempt) lifecycle.current++;
      unsubscribe();
    };
  }, [account]);
  const retry = useCallback(async () => {
    if (!account || !session || !base || !canEnter || busy.current) return;
    const attempt = generation.current;
    busy.current = true;
    setStatus('syncing');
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
        const renewed = await refreshSession({ ...session, expiresAt: 0 });
        if (!renewed || renewed.idToken === session.idToken)
          throw new SyncError(
            401,
            'Sign in again to sync. Your device changes are preserved.',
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
        setError('');
        setStatus(
          Object.keys(s.conflicts).length
            ? 'conflict'
            : s.pending.length
              ? 'pending'
              : 'synced',
        );
        failureCount.current = 0;
      }
    } catch (e) {
      if (attempt === generation.current) {
        setError(e instanceof Error ? e.message : 'Sync unavailable');
        setStatus(
          e instanceof SyncError && e.status === null
            ? 'saved locally'
            : 'action required',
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
    } finally {
      busy.current = false;
    }
  }, [account, session, base, canEnter]);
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
    if (!loaded || !account || !canEnter) return;
    const delay = Math.min(
      60000,
      failureCount.current
        ? 1000 * 2 ** Math.min(failureCount.current, 6) + Math.random() * 1000
        : 800,
    );
    const timer = setTimeout(() => {
      void retry();
    }, delay);
    const foreground = AppState.addEventListener('change', (s) => {
      if (s === 'active') void retry();
    });
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') void retry();
    }, 60000);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
      foreground.remove();
    };
    // Trigger once per edit/queue change; successful reconciliation must not create a polling loop.
  }, [account, canEnter, loaded, pendingCount, installation, retry]);
  const write = useCallback(
    async (updates: Updates) => {
      if (!account) throw new Error('Account unavailable');
      const attempt = generation.current;
      try {
        const s = await edit(account, updates);
        if (attempt !== generation.current) return;
        setStore(s);
        setStatus('pending');
        setError('');
        void retry();
      } catch (e) {
        if (attempt === generation.current) {
          setStatus('action required');
          setError(
            e instanceof Error
              ? e.message
              : 'Changes could not be saved on this device.',
          );
        }
        throw e;
      }
    },
    [account, retry],
  );
  const resolve = useCallback(
    async (key: string, choice: 'local' | 'remote') => {
      if (!account) return;
      const attempt = generation.current;
      await resolveConflict(account, key, choice);
      const s = await load(account);
      if (attempt !== generation.current) return;
      setStore(s);
      void retry();
    },
    [account, retry],
  );
  const reset = useCallback(
    async (range: unknown) => {
      if (!account || !session || !base || !canEnter)
        throw new Error('Internet and account access are required.');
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
    [account, session, base, canEnter],
  );
  return (
    <Context.Provider
      value={{ store, status, error, write, retry, resolve, reset }}
    >
      {children}
    </Context.Provider>
  );
}
export { visible };
