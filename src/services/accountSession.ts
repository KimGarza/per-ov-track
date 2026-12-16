import { apiPost, ApiError } from './api';
export const TERMS_VERSION = '2026-12-02';
export type AccountResult = { user: { id: string; account_subject?: string }; created: boolean; termsAccepted: boolean };
export async function initializeAccount(idToken: string, acceptTerms = false, enrollment?: { ticket: string; federated?: boolean }): Promise<AccountResult> {
  let result: AccountResult;
  try {
    result = await apiPost<AccountResult>('/users/me/sync', {
      termsAccepted: acceptTerms, termsVersion: TERMS_VERSION,
      ...(enrollment && { ageTicket: enrollment.ticket, federatedEnrollment: enrollment.federated }),
    }, { token: idToken, timeoutMs: 15000 });
  }
  catch (error) {
    if (error instanceof ApiError) {
      const failed = (message: string) => Object.assign(new Error(message), { status: error.status, reason: error.reason });
      if (error.status === 428) throw failed('Agree to the Terms and Conditions on the sign-up screen before creating your account.');
      if (error.status === 412) throw failed('Complete the age check or parent approval for this account.');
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
