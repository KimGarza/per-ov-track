import { ApiError, apiPost } from './api';
import { AuthenticationError } from './cognito';
import { normalizeEmail } from '@/utils/authValidation';

type RecoveryPurpose = "reset" | "signup";

export async function requestRecoveryCode(email: string, purpose: RecoveryPurpose = "reset") {
  try {
    const result = await apiPost<{ requested: boolean; retryAfterSeconds?: number }>(
      '/auth/password-reset/start', { email: normalizeEmail(email), purpose }, { timeoutMs: 18000 },
    );
    if (!result.requested && typeof result.retryAfterSeconds === 'number' && result.retryAfterSeconds >= 1) {
      const seconds = result.retryAfterSeconds;
      const minutes = Math.ceil(seconds / 60);
      const wait = seconds < 60 ? `${seconds} sec` : `${minutes} min`;
      throw new AuthenticationError(
        'RecoveryInProgress',
        `A verified password request is already open. Finish it where you entered the code, or try again in ${wait}.`,
      );
    }
    return result;
  } catch (error) {
    if (error instanceof ApiError && error.status === 503)
      throw new AuthenticationError('RecoveryUnavailable', 'We couldn’t send a verification code. Try again shortly.');
    throw error;
  }
}

export async function verifyRecoveryCode(email: string, code: string, purpose: RecoveryPurpose) {
  try {
    const { grant } = await apiPost<{ grant: string }>('/auth/password-reset/verify', {
      email: normalizeEmail(email), code: code.trim(), purpose,
    });
    if (typeof grant !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(grant))
      throw new AuthenticationError('RecoveryUnavailable', 'Could not verify the code. Please try again.');
    return grant;
  } catch (error) {
    if (error instanceof ApiError && error.status === 400)
      throw new AuthenticationError('InvalidRecoveryCode', 'That code is incorrect, expired, or already used.');
    throw error;
  }
}

export async function completePasswordRecovery(email: string, grant: string, password: string, purpose: RecoveryPurpose) {
  try {
    await apiPost('/auth/password-reset/complete', { email: normalizeEmail(email), grant, password, purpose }, { timeoutMs: 18000 });
  } catch (error) {
    if (error instanceof ApiError && error.status === 400)
      throw new AuthenticationError('InvalidResetGrant', 'Your reset session expired. Request a new code.');
    if (error instanceof ApiError && error.status === 422)
      throw new AuthenticationError('InvalidPassword', 'Your password does not meet the requirements.');
    throw error;
  }
}


export function createRecoveryAttempt() {
  let verified: { email: string; code: string; grant: string; purpose: RecoveryPurpose } | undefined;
  async function verify(address: string, input: string, purpose: RecoveryPurpose = "reset") {
    const email = normalizeEmail(address);
    const code = input.trim();
    if (verified?.email !== email || verified.code !== code || verified.purpose !== purpose)
      verified = { email, code, purpose, grant: await verifyRecoveryCode(email, code, purpose) };
    return verified;
  }
  return {
    verify,
    clear() { verified = undefined; },
    async complete(address: string, input: string, password: string, purpose: RecoveryPurpose = "reset") {
      const { email, grant } = await verify(address, input, purpose);
      try {
        await completePasswordRecovery(email, grant, password, purpose);
        verified = undefined;
      } catch (error) {
        if (error instanceof AuthenticationError && error.code === 'InvalidResetGrant')
          verified = undefined;
        throw error;
      }
    },
  };
}
