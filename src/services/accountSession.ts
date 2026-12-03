import { apiPost, ApiError } from './api';
export const TERMS_VERSION = '2026-12-02';
export type AccountResult = { user: { id: string }; created: boolean; termsAccepted: boolean };
export async function initializeAccount(idToken: string, acceptTerms = false): Promise<AccountResult> {
  let result: AccountResult;
  try { result = await apiPost<AccountResult>('/users/me/sync', { termsAccepted: acceptTerms, termsVersion: TERMS_VERSION }, { token: idToken, timeoutMs: 15000 }); }
  catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 428) throw new Error('Agree to the Terms and Conditions on the sign-up screen before creating your account.');
      if (error.status === 403) throw new Error('Please verify your email before continuing.');
      if (error.status === 401) throw new Error('Your sign-in expired. Please sign in again.');
      throw new Error('Could not connect to your Crimson Rhythm account. Please check your connection or try again shortly.');
    }
    throw new Error('Your Crimson Rhythm account could not be opened. Please try again shortly.');
  }
  if (!result?.user?.id || typeof result.created !== 'boolean' || typeof result.termsAccepted !== 'boolean') throw new Error('Your account service returned an unexpected response. Please try again shortly.');
  return result;
}
export async function recordTermsAcceptance(idToken: string) {
  const result = await apiPost<{ accepted: boolean }>('/users/me/terms', { agree: true, version: TERMS_VERSION }, { token: idToken });
  return result.accepted;
}
