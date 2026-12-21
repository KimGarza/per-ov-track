import { randomUUID } from 'expo-crypto';
import { forgetJournalKey } from '@/src/services/journalCrypto';
import { readOffline, clearOffline } from '@/src/services/offlineAccess';
import { initializeAccount, recordTermsAcceptance, type AccountResult } from '@/src/services/accountSession';
import { apiGet, apiPost, onSessionRejected, saveAccountPreferredName } from '@/src/services/api';
import { reportError } from '@/src/services/diagnostics';
import { AppState, Platform } from 'react-native';
import { AuthenticationError, emailSignIn, signInAfterConfirmation } from '@/src/services/cognito';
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
  hasRecentAuthentication,
  decodeProfile,
  loadSession,
  redirectUri,
  refreshSession,
  revokeSession,
  saveSession,
  setSignedOutNotice,
  toSession,
  type Profile,
  type Session,
} from '@/src/services/auth';

async function removeRememberedKey(session: Session) {
  const account = sessionProfile(session).sub;
  if (account) await forgetJournalKey(account).catch(() =>
    reportError("journal.cleanup", new Error("Device key cleanup failed")));
}

function accountStatus(error: unknown) {
  return error && typeof error === 'object' && 'status' in error ? error.status : undefined;
}

WebBrowser.maybeCompleteAuthSession();
function sessionProfile(session: Session): Profile {
  const profile = decodeProfile(session.idToken);
  return { ...profile, sub: session.accountSubject ?? profile.sub, preferredName: session.preferredName, accountCreatedAt: session.accountCreatedAt };
}

function accountSession(session: Session, user: AccountResult["user"]): Session {
  return {
    ...session, accountSubject: user.account_subject ?? session.accountSubject,
    accountCreatedAt: user.created_at ?? session.accountCreatedAt,
    preferredName: user.preferred_name, namePromptPending: user.name_prompt_pending === true,
  };
}

type AuthContextValue = {
  savePreferredName: (name: string) => Promise<void>;
  ready: boolean;
  termsAccepted: boolean;
  termsUpdateRequired: boolean;
  requireTerms: (updated: boolean) => void;
  accountError: string;
  accountPending: boolean;
  retryAccount: () => Promise<void>;
  acceptTerms: (version?: string) => Promise<void>;
  session: Session | null;
  profile: Profile | null;
  signIn: (provider: 'Google' | 'SignInWithApple') => Promise<void>;
  signInWithEmail: (email: string, password: string, acceptedTerms?: string | boolean) => Promise<void>;
  signInVerifiedEmail: (email: string, confirmationSession: string, acceptedTerms: string | boolean) => Promise<void>;
  reauthenticate: (method: 'Google' | 'SignInWithApple' | 'password', password?: string) => Promise<string | undefined>;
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
  const [termsUpdateRequired, setTermsUpdateRequired] = useState(false);
  const requireTerms = useCallback((updated: boolean) => {
    setTermsAccepted(false);
    setTermsUpdateRequired(updated);
  }, []);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  useEffect(() => {
    let active = true;
    const attempt = generation.current;
    const isCurrent = () => active && attempt === generation.current;
    (async () => {
      const stored = await loadSession();
      let current = stored ? await refreshSession(stored) : null;
      if (stored && !current && isCurrent()) await removeRememberedKey(stored);
      if (!isCurrent()) return;
      if (current) {
        const sub = decodeProfile(current.idToken).sub;
        try {
          const result = await initializeAccount(current.idToken);
          if (!isCurrent()) return;
          current = accountSession(current, result.user);
          current.journalLogin ??= randomUUID();
          await saveSession(current).catch(() => {});
          setTermsAccepted(result.termsAccepted); setTermsUpdateRequired(result.termsUpdateRequired === true);
        } catch (error) {
          if (!isCurrent()) return;
          const status = accountStatus(error);
          const denied = status === 401 || status === 403 || status === 404;
          if (denied) {
            await removeRememberedKey(current);
            await clearOffline(sub).catch(() => {});
            if (!isCurrent()) return;
            if (error instanceof Error && "code" in error && error.code === "ACCOUNT_DELETED") {
              const { removeAccountStore } = await import("../services/sync/engine");
              await removeAccountStore(sessionProfile(current).sub).catch(() => {});
              await saveSession(null);
              return;
            }
            if (status === 401) {
              await saveSession(null).catch(() => reportError("auth.expired-storage", new Error("Could not clear rejected session")));
              return;
            }
            setAccountPending(true);
            setAccountError(error instanceof Error ? error.message : 'This account is unavailable.');
          } else {
            const grant = await readOffline(sub);
            if (!isCurrent()) return;
            if (grant?.termsAccepted === true) setTermsAccepted(true);
            else {
              setAccountPending(true);
              setAccountError('Your account setup could not be checked. Connect to continue; your saved records are preserved.');
            }
          }
        }
      }
      if (isCurrent()) {
        setSession(current);
        setProfile(current ? sessionProfile(current) : null);
      }
    })().catch(() => {}).finally(() => {
      if (active) setReady(true);
    });
    return () => { active = false; };
  }, []);

  const finishSignIn = useCallback(
    async (
      next: Session,
      attempt = generation.current,
      acceptedTerms: string | boolean = false,
    ) => {
      if (attempt !== generation.current) {
        await revokeSession(next, false);
        return;
      }
      let result;
      try {
        result = await initializeAccount(next.idToken, acceptedTerms);
      } catch (error) {
        reportError('auth.account-initialization', error);
        if (error instanceof Error && "code" in error && error.code === "SIGNUP_REVIEW_REQUIRED")
          throw new AuthenticationError("SignupReviewRequired", error.message);
        if (accountStatus(error) === 409) throw new AuthenticationError('AccountConflict', 'There was a problem creating your account.');
        if (accountStatus(error) === 403) throw new AuthenticationError('AccountUnavailable', 'This account is unavailable. Contact support if you need help.');
        throw new AuthenticationError('AccountInitializationFailed', 'You signed in, but we couldn’t open your account. Please try again.');
      }
      if (attempt !== generation.current) {
        await revokeSession(next, false);
        return;
      }
      next = { ...accountSession(next, result.user), journalLogin: randomUUID() };
      await saveSession(next);
      if (attempt !== generation.current) return;
      setProfile(sessionProfile(next));
      setSession(next);
      setTermsAccepted(result.termsAccepted); setTermsUpdateRequired(result.termsUpdateRequired === true);
      setAccountPending(false);
      setAccountError('');
    },
    [],
  );
  const signInWithEmail = useCallback(
    async (email: string, password: string, acceptedTerms: string | boolean = false) => {
      const attempt = ++generation.current;
      await finishSignIn(await emailSignIn(email, password), attempt, acceptedTerms);
    },
    [finishSignIn],
  );
  const signInVerifiedEmail = useCallback(
    async (email: string, confirmationSession: string, acceptedTerms: string | boolean) => {
      const attempt = ++generation.current;
      await finishSignIn(await signInAfterConfirmation(email, confirmationSession), attempt, acceptedTerms);
    },
    [finishSignIn],
  );
  const federatedSession = useCallback(
    async (provider: 'Google' | 'SignInWithApple') => {
      if (!redirectUri) {
        throw new AuthenticationError('ProviderAuthorizationFailed', 'Expo Go needs an exact Metro callback in EXPO_PUBLIC_AUTH_REDIRECT_URI that is allowlisted in Cognito.');
      }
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
        if (result.type === 'error') {
          reportError('auth.provider-authorization', result.error);
          throw new AuthenticationError('ProviderAuthorizationFailed', 'Google or Apple couldn’t complete sign-in. Please try again.');
        }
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
      return toSession(token);
    },
    [],
  );
  const signIn = useCallback(async (provider: 'Google' | 'SignInWithApple') => {
    const attempt = ++generation.current;
    const next = await federatedSession(provider);
    if (next) await finishSignIn(next, attempt);
  }, [federatedSession, finishSignIn]);

  useEffect(() => {
    if (!session) return;
    let active = true;
    let refreshing = false;
    let retryDelay = 15_000;
    let timer: ReturnType<typeof setTimeout>;
    const attempt = generation.current;
    const current = () => active && attempt === generation.current;
    const untilRefresh = () => (session.expiresAt - Date.now() / 1000 - 90) * 1000;
    const schedule = (delay: number) => {
      clearTimeout(timer);
      timer = setTimeout(() => void renew(), delay);
    };
    const renew = async () => {
      if (!current() || refreshing) return;
      refreshing = true;
      try {
        const next = await refreshSession(session);
        if (!current()) return;
        if (next === session) {
          schedule(Math.max(retryDelay, untilRefresh()));
          retryDelay = Math.min(retryDelay * 2, 60_000);
          return;
        }
        setSession(next);
        setProfile(next ? sessionProfile(next) : null);
        if (!next) {
          void removeRememberedKey(session);
          setSignedOutNotice('Your session expired. Sign in again to continue.');
          setTermsAccepted(false);
          setAccountPending(false);
          setAccountError('');
        }
      } catch {
        if (current()) schedule(retryDelay);
      } finally {
        refreshing = false;
      }
    };
    schedule(Math.max(1000, untilRefresh()));
    const foreground = AppState.addEventListener('change', (state) => {
      if (state === 'active') void renew();
    });
    return () => {
      active = false;
      clearTimeout(timer);
      foreground.remove();
    };
  }, [session]);

  const reauthenticate = useCallback(async (
    method: 'Google' | 'SignInWithApple' | 'password',
    password?: string,
  ) => {
    const attempt = generation.current;
    if (!profile?.sub) return;
    const next = method === 'password'
      ? await emailSignIn(profile.email ?? '', password ?? '')
      : await federatedSession(method);
    if (!next) return;
    const tokenSubject = decodeProfile(next.idToken).sub;
    const accountSubject = tokenSubject === profile.sub ? tokenSubject :
      (await apiGet<{ user: { account_subject?: string } }>('/users/me', { token: next.idToken })
        .catch(() => undefined))?.user.account_subject;
    if (attempt !== generation.current || accountSubject !== profile.sub) {
      await revokeSession(next, false);
      throw new AuthenticationError('AccountMismatch', 'Choose the account you are currently signed in to.');
    }
    if (!hasRecentAuthentication(next.idToken)) {
      await revokeSession(next, false);
      throw new AuthenticationError('SignInTooOld', 'A fresh sign-in is required to delete your account.');
    }
    return next.idToken;
  }, [federatedSession, profile]);

  useEffect(() => {
    if (!session) return;
    const attempt = generation.current;
    return onSessionRejected?.((token) => {
      if (attempt !== generation.current || token !== session.idToken) return;
      void removeRememberedKey(session);
      setSignedOutNotice('Your session expired. Sign in again to continue.');
      generation.current++;
      invalidateSessions();
      setSession(null);
      setProfile(null);
      setTermsAccepted(false);
      setAccountPending(false);
      setAccountError('');
      void saveSession(null).catch(() => {});
      const sub = decodeProfile(token).sub;
      if (sub) void clearOffline(sub).catch(() => {});
    });
  }, [session]);

  const retryAccount = useCallback(async () => {
    if (!session) return;
    const attempt = generation.current;
    setAccountError('');
    try {
      const current = await refreshSession(session);
      if (!current) throw Object.assign(new Error('Sign in again to check your account.'), { status: 401 });
      const result = await initializeAccount(current.idToken);
      if (attempt !== generation.current) return;
      const resolved = accountSession(current, result.user);
      await saveSession(resolved).catch(() => {});
      if (attempt !== generation.current) return;
      setSession(resolved); setProfile(sessionProfile(resolved)); setTermsAccepted(result.termsAccepted); setTermsUpdateRequired(result.termsUpdateRequired === true); setAccountPending(false);
    } catch (error) {
      if (attempt !== generation.current) return;
      if (accountStatus(error) === 401) {
        void removeRememberedKey(session);
        generation.current++;
        invalidateSessions();
        setSession(null); setProfile(null); setTermsAccepted(false); setAccountPending(false);
        await saveSession(null).catch(() => {});
        const sub = decodeProfile(session.idToken).sub;
        if (sub) await clearOffline(sub).catch(() => {});
        return;
      }
      setAccountError(error instanceof Error ? error.message : 'Account verification unavailable.');
    }
  }, [session]);
  const savePreferredName = useCallback(async (name: string) => {
    if (!session) throw new Error('Sign in again to save your name.');
    const attempt = generation.current;
    const current = await refreshSession(session);
    if (!current || attempt !== generation.current) return;
    const { preferredName } = await saveAccountPreferredName(current.idToken, name);
    if (attempt !== generation.current) return;
    const next = { ...current, preferredName, namePromptPending: false };
    await saveSession(next).catch(() => {});
    if (attempt !== generation.current) return;
    setSession(next);
    setProfile(sessionProfile(next));
  }, [session]);
  const acceptTerms = useCallback(async (version?: string) => {
    if (!session) throw new Error('Sign in again to accept the terms.');
    const attempt = generation.current;
    const current = await refreshSession(session);
    if (!current || attempt !== generation.current) throw new Error('Sign in again to accept the terms.');
    if (!(await recordTermsAcceptance(current.idToken, version))) throw new Error('The acceptance could not be confirmed. Please try again.');
    if (attempt === generation.current) { setTermsAccepted(true); setTermsUpdateRequired(false); }
  }, [session]);
  const signOut = useCallback(async () => {
    const attempt = ++generation.current;
    invalidateSessions();
    const previous = session;
    const cleanup = previous && removeRememberedKey(previous);
    setSession(null); setProfile(null); setTermsAccepted(false); setAccountPending(false); setAccountError('');
    await saveSession(null).catch(() => reportError("auth.logout-storage", new Error("Could not remove the stored session")));
    await cleanup;
    const tokenSubject = session ? decodeProfile(session.idToken).sub : undefined;
    if (tokenSubject) await clearOffline(tokenSubject).catch(() => {});
    await clearBillingIdentity().catch(() => {});
    if (session)
      await apiPost('/auth/sign-out', {}, { token: session.idToken }).catch(
        () => reportError("auth.logout-api", new Error("API session revocation failed")),
      );
    await revokeSession(previous, false).catch(() => {});
    if (attempt !== generation.current) return;
    const configuredReturnUri = process.env.EXPO_PUBLIC_COGNITO_LOGOUT_URL;
    if (Platform.OS === 'web' && typeof window !== 'undefined' && !configuredReturnUri) {
      const { hostname, origin } = window.location;
      if (['localhost', '127.0.0.1', '[::1]'].includes(hostname) && origin !== 'http://localhost:8081') {
        setSignedOutNotice('Signed out of Crimson Rhythm. Your hosted sign-in session may still be active on this browser.');
        window.location.replace('/welcome');
        return;
      }
    }
    let config;
    try { config = authConfig(); } catch { return; }
    const { clientId, logoutEndpoint } = config;
    const returnUri =
      configuredReturnUri ||
      (Platform.OS === 'web' && typeof window !== 'undefined'
        ? `${window.location.origin}/welcome`
        : 'crimsonrhythm://welcome');
    const url = `${logoutEndpoint}?client_id=${encodeURIComponent(clientId)}&logout_uri=${encodeURIComponent(returnUri)}`;
    if (Platform.OS === 'web') window.location.assign(url);
    else await WebBrowser.openAuthSessionAsync(url, returnUri).catch(() => {});
  }, [session]);
  const value = useMemo(
    () => ({ ready, session, profile, termsAccepted, termsUpdateRequired, requireTerms, accountError, accountPending, retryAccount, acceptTerms, savePreferredName, signIn, signInWithEmail, signInVerifiedEmail, reauthenticate, signOut }),
    [ready, session, profile, termsAccepted, termsUpdateRequired, requireTerms, accountError, accountPending, retryAccount, acceptTerms, savePreferredName, signIn, signInWithEmail, signInVerifiedEmail, reauthenticate, signOut],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
