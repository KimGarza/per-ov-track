import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { useAuth } from './AuthProvider';
import { apiGet } from '@/src/services/api';
import { isDevelopmentBrowser } from '@/src/services/developmentAccess';
import { resolveSubscriptionAccess, type AccessStatus } from '@/src/services/subscriptionAccess';
export type { AccessStatus } from '@/src/services/subscriptionAccess';
const Context = createContext<{ status: 'loading' | 'active' | 'locked' | 'error'; refresh: () => Promise<AccessStatus | null> } | null>(null);
export function useSubscription() {
  const context = useContext(Context);
  if (!context) throw new Error('SubscriptionProvider missing');
  return context;
}
export function SubscriptionProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const [status, setStatus] = useState<'loading' | 'active' | 'locked' | 'error'>(session && isDevelopmentBrowser() ? 'active' : 'loading');
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++request.current;
    if (!session) return null;
    try {
      const result = await resolveSubscriptionAccess(session.idToken, () => apiGet<AccessStatus>('/billing/status', { token: session.idToken }));
      if (!result) return null;
      const active = result.active === true && !!result.expiresAt && Date.parse(result.expiresAt) > Date.now();
      if (id === request.current) setStatus(active ? 'active' : 'locked');
      return { ...result, active };
    } catch { if (id === request.current) setStatus('error'); return null; }
  }, [session]);
  const invalidate = useCallback(() => { request.current++; }, []);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => { if(active) return refresh(); });
    const interval = setInterval(() => { if (AppState.currentState === 'active') void refresh(); }, 60000);
    const listener = AppState.addEventListener('change', state => { if (state === 'active') void refresh(); });
    return () => { active=false; invalidate(); clearInterval(interval); listener.remove(); };
  }, [refresh,invalidate]);
  return <Context.Provider value={{ status, refresh }}>{children}</Context.Provider>;
}
