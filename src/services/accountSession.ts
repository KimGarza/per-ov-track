import { apiPost, ApiError } from './api';

type AccountResult = { user: { id: string }; created: boolean };
export async function initializeAccount(idToken: string): Promise<AccountResult> {
  try {
    const result = await apiPost<AccountResult>('/users/me/sync', {}, { token: idToken, timeoutMs: 15000 });
    if (!result?.user?.id || typeof result.created !== 'boolean') throw new Error('Your account service returned an unexpected response. Please try again shortly.');
    return result;
  } catch (error) {
    if (error instanceof ApiError) {
      if (error.status === 403) throw new Error('Please verify your email before continuing.');
      if (error.status === 401) throw new Error('Your sign-in expired. Please sign in again.');
      throw new Error('Could not connect to your Crimson Rhythm account. Please check your connection or try again shortly.');
    }
    throw new Error('Your Crimson Rhythm account could not be opened. Please try again shortly.');
  }
}
