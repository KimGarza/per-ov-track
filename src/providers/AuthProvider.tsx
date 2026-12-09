import { readOffline, clearOffline } from '@/src/services/offlineAccess';
import { initializeAccount, recordTermsAcceptance } from '@/src/services/accountSession';
import { apiPost } from '@/src/services/api';
import { reportError } from '@/src/services/diagnostics';
import { AppState, Platform } from 'react-native';
import { emailSignIn, signInAfterConfirmation } from '@/src/services/cognito';
import { clearBillingIdentity } from '@/src/services/billing';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';
import {
  authConfig,
  invalidateSessions,
  decodeProfile,
  loadSession,
  redirectUri,
  refreshSession,
  revokeSession,
  saveSession,
  toSession,
  type Profile,
  type Session,
} from '@/src/services/auth';

WebBrowser.maybeCompleteAuthSession();
type AuthContextValue = {
  ready: boolean;
  termsAccepted: boolean;
  accountError: string;
  accountPending: boolean;
  retryAccount: () => Promise<void>;
  acceptTerms: () => Promise<void>;
  session: Session | null;
  profile: Profile | null;
  signIn: (
    provider?: 'Google' | 'SignInWithApple',
    mode?: 'login' | 'signup',
    acceptedTerms?: boolean,
  ) => Promise<void>;
  signInWithEmail: (email: string, password: string, acceptedTerms?: boolean) => Promise<void>;
  signInVerifiedEmail: (email: string, confirmationSession: string, acceptedTerms: boolean) => Promise<void>;
  signOut: () => Promise<void>;
};
const Context = createContext<AuthContextValue | null>(null);
export const useAuth = () => {
  const context = useContext(Context);
  if (!context) throw new Error('AuthProvider missing');
  return context;
};

export function AuthProvider({ children }: { children: ReactNode }) {
  const generation = useRef(0);
  const [ready, setReady] = useState(false);
  const [accountError, setAccountError] = useState('');
  const [accountPending, setAccountPending] = useState(false);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  useEffect(() => {
    let active = true;
    (async () => {
      const stored = await loadSession();
      const current = stored ? await refreshSession(stored) : null;
      if (current) {
        let denied = false;
        const result = await initializeAccount(current.idToken).catch(error => {
          denied = !!error && typeof error === 'object' && 'status' in error && [401,403,404].includes(Number(error.status));
          return null;
        });
        if (active && result) setTermsAccepted(result.termsAccepted);
        if (active && !result) {
          if (denied) await clearOffline(decodeProfile(current.idToken).sub).catch(() => {});
          const grant = denied ? null : await readOffline(decodeProfile(current.idToken).sub);
          if (active && grant?.termsAccepted === true) setTermsAccepted(true);
          else if (active) { setAccountPending(true); setAccountError('Your account setup could not be checked. Connect to continue; your saved records are preserved.'); }
        }
      }
      if (active) {
        setSession(current);
        setProfile(current ? decodeProfile(current.idToken) : null);
        setReady(true);
      }
    })().catch(() => {
      if (active) setReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  const finishSignIn = useCallback(
    async (
      next: Session,
      mode: 'login' | 'signup' = 'login',
      attempt = generation.current,
      acceptedTerms = false,
    ) => {
      const result = await initializeAccount(next.idToken, acceptedTerms);
      if (mode === 'signup' && result.created === false) {
        await revokeSession(next);
        throw new Error(
          'This account is already registered. Choose Sign in to continue.',
        );
      }
      if (attempt !== generation.current) return;
      await saveSession(next);
      if (attempt !== generation.current) return;
      setProfile(decodeProfile(next.idToken));
      setSession(next);
      setTermsAccepted(result.termsAccepted);
      setAccountPending(false);
      setAccountError('');
    },
    [],
  );
  const signInWithEmail = useCallback(
    async (email: string, password: string, acceptedTerms = false) => {
      const attempt = ++generation.current;
      await finishSignIn(await emailSignIn(email, password), 'login', attempt, acceptedTerms);
    },
    [finishSignIn],
  );
  const signInVerifiedEmail = useCallback(
    async (email: string, confirmationSession: string, acceptedTerms: boolean) => {
      const attempt = ++generation.current;
      await finishSignIn(await signInAfterConfirmation(email, confirmationSession), 'login', attempt, acceptedTerms);
    },
    [finishSignIn],
  );
  const signIn = useCallback(
    async (
      provider?: 'Google' | 'SignInWithApple',
      mode: 'login' | 'signup' = 'login',
      acceptedTerms = false,
    ) => {
      const attempt = ++generation.current;
      if (!provider)
        throw new Error('Choose Email, Google, or Apple to continue.');
      const { clientId, discovery } = authConfig();
      const request = new AuthSession.AuthRequest({
        clientId,
        redirectUri,
        responseType: AuthSession.ResponseType.Code,
        scopes: ['openid', 'email', 'profile', 'aws.cognito.signin.user.admin'],
        usePKCE: true,
        extraParams: {
          identity_provider: provider,
          prompt: provider === 'Google' ? 'select_account' : 'login',
        },
      });
      await request.makeAuthUrlAsync(discovery);
      const result = await request.promptAsync(discovery, {
        preferEphemeralSession: true,
      });
      if (result.type !== 'success' || !result.params.code) {
        if (result.type === 'error')
          throw new Error(
            'Provider sign-in could not be completed. Please try again.',
          );
        return;
      }
      if (!request.codeVerifier) throw new Error('PKCE verifier missing.');
      const token = await AuthSession.exchangeCodeAsync(
        {
          clientId,
          code: result.params.code,
          redirectUri,
          extraParams: { code_verifier: request.codeVerifier },
        },
        discovery,
      );
      const next = toSession(token);
      await finishSignIn(next, mode, attempt, acceptedTerms);
    },
    [finishSignIn],
  );

  useEffect(() => {
    if (!session) return;
    let active = true;
    const attempt = generation.current;
    const renew = async () => {
      const next = await refreshSession(session);
      if (active && attempt === generation.current) {
        setSession(next);
        setProfile(next ? decodeProfile(next.idToken) : null);
      }
    };
    const timer = setTimeout(
      () => {
        void renew();
      },
      Math.max(30000, (session.expiresAt - Date.now() / 1000 - 90) * 1000),
    );
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') void renew();
    });
    return () => {
      active = false;
      clearTimeout(timer);
      foreground.remove();
    };
  }, [session]);

  const retryAccount = useCallback(async () => {
    if (!session) return;
    const attempt = generation.current;
    setAccountError('');
    try {
      const current = await refreshSession(session);
      if (!current) throw new Error('Sign in again to check your account.');
      const result = await initializeAccount(current.idToken);
      if (attempt !== generation.current) return;
      setSession(current); setTermsAccepted(result.termsAccepted); setAccountPending(false);
    } catch (e) { if (attempt === generation.current) setAccountError(e instanceof Error ? e.message : 'Account verification unavailable.'); }
  }, [session]);
  const acceptTerms = useCallback(async () => {
    if (!session) throw new Error('Sign in again to accept the terms.');
    if (!(await recordTermsAcceptance(session.idToken))) throw new Error('The acceptance could not be confirmed. Please try again.');
    setTermsAccepted(true);
  }, [session]);
  const signOut = useCallback(async () => {
    const attempt = ++generation.current;
    invalidateSessions();
    const previous = session;
    setSession(null); setProfile(null); setTermsAccepted(false); setAccountPending(false); setAccountError('');
    await saveSession(null).catch(() => reportError("auth.logout-storage", new Error("Could not remove the stored session")));
    if (profile?.sub) await clearOffline(profile.sub).catch(() => {});
    await clearBillingIdentity().catch(() => {});
    if (session)
      await apiPost('/auth/sign-out', {}, { token: session.idToken }).catch(
        () => reportError("auth.logout-api", new Error("API session revocation failed")),
      );
    await revokeSession(previous, false).catch(() => {});
    if (attempt !== generation.current) return;
    let config;
    try { config = authConfig(); } catch { return; }
    const { clientId, logoutEndpoint } = config;
    const returnUri =
      process.env.EXPO_PUBLIC_COGNITO_LOGOUT_URL ||
      (Platform.OS === 'web' && typeof window !== 'undefined'
        ? `${window.location.origin}/welcome`
        : 'crimsonrhythm://welcome');
    const url = `${logoutEndpoint}?client_id=${encodeURIComponent(clientId)}&logout_uri=${encodeURIComponent(returnUri)}`;
    if (Platform.OS === 'web') window.location.assign(url);
    else await WebBrowser.openAuthSessionAsync(url, returnUri).catch(() => {});
  }, [session, profile]);
  const value = useMemo(
    () => ({ ready, session, profile, termsAccepted, accountError, accountPending, retryAccount, acceptTerms, signIn, signInWithEmail, signInVerifiedEmail, signOut }),
    [ready, session, profile, termsAccepted, accountError, accountPending, retryAccount, acceptTerms, signIn, signInWithEmail, signInVerifiedEmail, signOut],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
