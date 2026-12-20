import { apiPost, ApiError } from './api';
export const TERMS_VERSION = '2026-12-02';
export type AccountResult = { user: { id: string; account_subject?: string; created_at?: string; preferred_name?: string | null; name_prompt_pending?: boolean }; created: boolean; termsAccepted: boolean; termsUpdateRequired?: boolean };
export async function initializeAccount(idToken: string, acceptTerms: string | boolean = false): Promise<AccountResult> {
  let result: AccountResult;
  try { result = await apiPost<AccountResult>('/users/me/sync', { termsAccepted: !!acceptTerms, termsVersion: typeof acceptTerms === 'string' ? acceptTerms : TERMS_VERSION }, { token: idToken, timeoutMs: 15000 }); }
  catch (error) {
    if (error instanceof ApiError) {
      const failed = (message: string) => Object.assign(new Error(message), { status: error.status, reason: error.reason });
      if (error.status === 403 && error.code === "ACCOUNT_DELETED") throw error;
      if (error.status === 428) throw failed('Agree to the Terms and Conditions on the sign-up screen before creating your account.');
      if (error.code === 'SIGNUP_REVIEW_REQUIRED') throw Object.assign(
        failed('We can’t create your account right now. Please contact support@crimsonrhythm.app.'), { code: error.code });
      if (error.status === 403) throw failed('Your account is unavailable. Verify your email or contact support.');
      if (error.status === 401) throw failed('Your sign-in expired. Please sign in again.');
      throw failed('Could not connect to your Crimson Rhythm account. Please check your connection or try again shortly.');
    }
    throw new Error('Your Crimson Rhythm account could not be opened. Please try again shortly.');
  }
  if (!result?.user?.id || typeof result.created !== 'boolean' || typeof result.termsAccepted !== 'boolean') throw new Error('Your account service returned an unexpected response. Please try again shortly.');
  return result;
}
export async function recordTermsAcceptance(idToken: string, version = TERMS_VERSION) {
  const result = await apiPost<{ accepted: boolean }>('/users/me/terms', { agree: true, version }, { token: idToken });
  return result.accepted;
}
