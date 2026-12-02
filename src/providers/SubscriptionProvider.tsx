import {
  cacheOffline,
  readOffline,
  deviceId,
  clearOffline,
} from '@/src/services/offlineAccess';
import { decodeProfile } from '@/src/services/auth';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { useAuth } from './AuthProvider';
import { ApiError, apiGet, apiPost } from '@/src/services/api';
import { isDevelopmentBrowser } from '@/src/services/developmentAccess';
import {
  developmentAccess,
  resolveSubscriptionAccess,
  type AccessStatus,
} from '@/src/services/subscriptionAccess';
export type { AccessStatus } from '@/src/services/subscriptionAccess';
type Status = 'loading' | 'active' | 'locked' | 'error';
const Context = createContext<{
  status: Status;
  access: AccessStatus | null;
  canEnter: boolean;
  refresh: () => Promise<AccessStatus | null>;
  chooseLater: () => Promise<void>;
} | null>(null);
export function useSubscription() {
  const context = useContext(Context);
  if (!context) throw new Error('SubscriptionProvider missing');
  return context;
}
export function SubscriptionProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const local = !!session && isDevelopmentBrowser();
  const [status, setStatus] = useState<Status>(local ? 'active' : 'loading');
  const [access, setAccess] = useState<AccessStatus | null>(
    local ? developmentAccess : null,
  );
  const request = useRef(0);
  const expiryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refresh = useCallback(async () => {
    const id = ++request.current;
    if (!session) return null;
    const start = performance.now();
    const sub = decodeProfile(session.idToken).sub;
    try {
      const device = await deviceId();
      const result = await resolveSubscriptionAccess(session.idToken, () =>
        apiGet<AccessStatus>('/billing/status?device=' + device, {
          token: session.idToken,
        }),
      );
      if (!result || id !== request.current) return null;
      // Use the server clock plus elapsed monotonic time, not the device wall clock.
      const remaining =
        Date.parse(result.expiresAt ?? '') -
        Date.parse(result.serverNow ?? new Date().toISOString()) -
        (performance.now() - start);
      const active =
        result.active === true && Number.isFinite(remaining) && remaining > 0;
      const verified = { ...result, active };
      if (expiryTimer.current) clearTimeout(expiryTimer.current);
      await cacheOffline(sub, verified.offline);
      setAccess(verified);
      setStatus(active ? 'active' : 'locked');
      if (active)
        expiryTimer.current = setTimeout(
          () => {
            setStatus('locked');
            setAccess((current) =>
              current ? { ...current, active: false } : current,
            );
          },
          Math.min(remaining, 2147483647),
        );
      return verified;
    } catch (error) {
      if (id !== request.current) return null;
      const network =
        error instanceof ApiError &&
        (error.reason === 'network' ||
          error.reason === 'timeout' ||
          (error.status ?? 0) >= 500);
      const cached = network ? await readOffline(sub) : null;
      if (id !== request.current) return null;
      if (cached) {
        setAccess(cached);
        setStatus('active');
        if (expiryTimer.current) clearTimeout(expiryTimer.current);
        expiryTimer.current = setTimeout(
          () => {
            setStatus('locked');
            setAccess(null);
          },
          Math.max(0, Date.parse(cached.expiresAt!) - Date.now()),
        );
        return cached;
      }
      if (!network) await clearOffline(sub);
      setStatus('error');
      setAccess(null);
      return null;
    }
  }, [session]);
  const chooseLater = useCallback(async () => {
    if (!session) throw new Error('Sign in to continue.');
    await apiPost('/billing/choose-later', {}, { token: session.idToken });
    const result = await refresh();
    if (!result?.active || !result.planPromptSeen)
      throw new Error('Free access could not be confirmed. Please try again.');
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
      if (AppState.currentState === 'active') void refresh();
    }, 60000);
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setStatus('loading');
        setAccess(null);
        void refresh();
      }
    });
    return () => {
      active = false;
      invalidate();
      clearInterval(interval);
      listener.remove();
      if (expiryTimer.current) clearTimeout(expiryTimer.current);
    };
  }, [refresh, invalidate]);
  const canEnter =
    status === 'active' &&
    !(access?.accessKind === 'free' && !access.planPromptSeen);
  return (
    <Context.Provider
      value={{ status, access, canEnter, refresh, chooseLater }}
    >
      {children}
    </Context.Provider>
  );
}
