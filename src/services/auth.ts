import * as AuthSession from 'expo-auth-session';
import * as SecureStore from 'expo-secure-store';
import { isRunningInExpoGo } from 'expo';
import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Linking from 'expo-linking';
import { reportError } from './diagnostics';

const signedOutNoticeKey = 'crimson:signed-out-notice';
let signedOutNotice: string | undefined;

export function setSignedOutNotice(message: string) {
  const previous = takeSignedOutNotice();
  signedOutNotice = previous ? `${previous} ${message}` : message;
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(signedOutNoticeKey, signedOutNotice);
  } catch {
    // Keep the in-memory notice when browser storage is unavailable.
  }
}

export function takeSignedOutNotice() {
  let message = signedOutNotice;
  signedOutNotice = undefined;
  if (Platform.OS !== 'web' || typeof window === 'undefined') return message;
  try {
    message = window.sessionStorage.getItem(signedOutNoticeKey) ?? message;
    window.sessionStorage.removeItem(signedOutNoticeKey);
  } catch {
    // The in-memory notice is still usable.
  }
  return message;
}

const domain = process.env.EXPO_PUBLIC_COGNITO_DOMAIN?.trim().replace(/^https?:\/\//, '').replace(/\/$/, '');
const clientId = process.env.EXPO_PUBLIC_COGNITO_CLIENT_ID?.trim();
// Cognito requires the same exact allowlisted redirect for authorization and
// code exchange. StoreClient alone is not sufficient to identify Expo Go.
function resolveRedirectUri(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.origin}/auth/callback`;
  }

  if (Platform.OS !== 'web' && typeof __DEV__ !== 'undefined' && __DEV__ &&
      (isRunningInExpoGo() || Constants.expoGoConfig != null)) {
    const configured = process.env.EXPO_PUBLIC_AUTH_REDIRECT_URI?.trim();
    const candidate = configured || Linking.createURL('auth/callback');
    // Never send an Expo Go sign-in to the installed app's custom scheme.
    // Only the Metro project callback, without credentials/query/hash, is valid.
    return /^exps?:\/\/[A-Za-z0-9.-]+(?::\d+)?\/--\/auth\/callback$/.test(candidate)
      ? candidate
      : '';
  }

  return Constants.executionEnvironment === ExecutionEnvironment.StoreClient
    ? Linking.createURL('auth/callback')
    : 'crimsonrhythm://auth/callback';
}

export const redirectUri = resolveRedirectUri();
const storageKey = 'crimson-rhythm-session-v1';

export type Session = { accessToken: string; idToken: string; refreshToken?: string; expiresAt: number; accountSubject?: string; accountCreatedAt?: string; journalLogin?: string; preferredName?: string | null; namePromptPending?: boolean };
export type Profile = { sub: string; auth_time?: number; origin_jti?: string; email_verified?: boolean | string; email?: string; name?: string; given_name?: string; family_name?: string; preferredName?: string | null; accountCreatedAt?: string };

export function authConfig() {
  if (!domain || !clientId) throw new Error('Cognito is not configured. Set EXPO_PUBLIC_COGNITO_DOMAIN and EXPO_PUBLIC_COGNITO_CLIENT_ID.');
  const region = process.env.EXPO_PUBLIC_COGNITO_REGION?.trim() || domain.split('.auth.')[1]?.split('.')[0];
  if (!region) throw new Error('Set EXPO_PUBLIC_COGNITO_REGION for this Cognito domain.');
  return { clientId, region, logoutEndpoint: `https://${domain}/logout`, discovery: {
    authorizationEndpoint: `https://${domain}/oauth2/authorize`,
    tokenEndpoint: `https://${domain}/oauth2/token`,
    revocationEndpoint: `https://${domain}/oauth2/revoke`,
  } };
}

export function decodeProfile(idToken: string): Profile {
  try {
    const payload = idToken.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = payload.padEnd(Math.ceil(payload.length / 4) * 4, '=');
    const decoded = globalThis.atob(padded);
    return JSON.parse(decoded) as Profile;
  } catch { return { sub: '' }; }
}

export function hasRecentAuthentication(idToken: string) {
  const authTime = decodeProfile(idToken).auth_time;
  const now = Math.floor(Date.now() / 1000);
  return typeof authTime === 'number' && authTime >= now - 300 && authTime <= now + 30;
}

export function toSession(token: AuthSession.TokenResponse, previous?: Session): Session {
  if (!token.accessToken || !token.idToken) throw new Error('Cognito did not return the expected tokens.');
  return {
    accessToken: token.accessToken, idToken: token.idToken,
    refreshToken: token.refreshToken ?? previous?.refreshToken,
    accountSubject: previous?.accountSubject,
    accountCreatedAt: previous?.accountCreatedAt,
    journalLogin: previous?.journalLogin,
    preferredName: previous?.preferredName,
    namePromptPending: previous?.namePromptPending,
    expiresAt: Math.floor(Date.now() / 1000) + (token.expiresIn ?? 3600),
  };
}

async function persistSession(session: Session | null) {
  if (Platform.OS === 'web') {
    // Never persist OAuth tokens in browser localStorage; web sessions are memory-only.
    return;
  }
  if (session) await SecureStore.setItemAsync(storageKey, JSON.stringify(session));
  else await SecureStore.deleteItemAsync(storageKey);
}

let storageQueue: Promise<unknown> = Promise.resolve();
let sessionGeneration = 0;
export function invalidateSessions() { sessionGeneration++; }
export function saveSession(session: Session | null) {
  const next = storageQueue.then(() => persistSession(session), () => persistSession(session));
  storageQueue = next.catch(() => {});
  return next;
}
export async function loadSession(): Promise<Session | null> {
  if (Platform.OS === 'web') return null;
  const raw = await SecureStore.getItemAsync(storageKey);
  if (!raw) return null;
  try { return JSON.parse(raw) as Session; } catch { await saveSession(null); return null; }
}

async function renewSession(session: Session): Promise<Session | null> {
  const attempt = sessionGeneration;
  if (session.expiresAt > Date.now() / 1000 + 90) return session;
  if (!session.refreshToken) return null;
  try {
    const { clientId, discovery } = authConfig();
    const refreshed = await AuthSession.refreshAsync({ clientId, refreshToken: session.refreshToken }, discovery);
    if (attempt !== sessionGeneration) return null;
    const next = toSession(refreshed, session);
    await saveSession(next).catch(() => {});
    return next;
  } catch (error) {
    // Network outages should not force an already-authenticated user to sign in again.
    // Expired tokens are never accepted by the server; this only preserves cached access.
    if (attempt !== sessionGeneration) return null;
    const message = error instanceof Error ? error.message.toLowerCase() : '';
    const code = String((error as { code?: string })?.code ?? "");
    if (!/invalid_grant|invalid_token|notauthorized|refresh token.*(expired|revoked|invalid)/i.test(code + " " + message)) return session;
    await saveSession(null);
    return null;
  }
}

export async function revokeSession(session: Session | null, clearLocal = true) {
  if (clearLocal) await saveSession(null);
  if (session?.refreshToken) {
    try {
      const { clientId, discovery } = authConfig();
      await AuthSession.revokeAsync({ clientId, token: session.refreshToken }, discovery);
    } catch { reportError("auth.cognito-revocation", new Error("Remote session revocation failed")); }
  }
}

const renewing = new Map<string, Promise<Session | null>>();
export function refreshSession(session: Session): Promise<Session | null> {
  if (session.expiresAt > Date.now() / 1000 + 90) return Promise.resolve(session);
  const key = session.refreshToken ?? session.idToken;
  const existing = renewing.get(key);
  if (existing) return existing;
  const result = renewSession(session).finally(() => { if (renewing.get(key) === result) renewing.delete(key); });
  renewing.set(key, result);
  return result;
}
