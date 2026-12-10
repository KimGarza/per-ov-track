import { ApiError, apiPost } from './api';
import { AuthenticationError } from './cognito';
import { normalizeEmail } from '@/utils/authValidation';

export async function requestRecoveryCode(email: string) {
  await apiPost('/auth/password-reset/start', { email: normalizeEmail(email) });
}

export async function verifyRecoveryCode(email: string, code: string) {
  try {
    const { grant } = await apiPost<{ grant: string }>('/auth/password-reset/verify', {
      email: normalizeEmail(email), code: code.trim(),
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

export async function completePasswordRecovery(email: string, grant: string, password: string) {
  try {
    await apiPost('/auth/password-reset/complete', { email: normalizeEmail(email), grant, password }, { timeoutMs: 18000 });
  } catch (error) {
    if (error instanceof ApiError && error.status === 400)
      throw new AuthenticationError('InvalidResetGrant', 'Your reset session expired. Request a new code.');
    if (error instanceof ApiError && error.status === 422)
      throw new AuthenticationError('InvalidPassword', 'Your password does not meet the requirements.');
    throw error;
  }
}


export function createRecoveryAttempt() {
  let verified: { email: string; code: string; grant: string } | undefined;
  return {
    clear() { verified = undefined; },
    async complete(address: string, input: string, password: string) {
      const email = normalizeEmail(address);
      const code = input.trim();
      if (verified?.email !== email || verified.code !== code)
        verified = { email, code, grant: await verifyRecoveryCode(email, code) };
      try {
        await completePasswordRecovery(email, verified.grant, password);
        verified = undefined;
      } catch (error) {
        if (error instanceof AuthenticationError && error.code === 'InvalidResetGrant')
          verified = undefined;
        throw error;
      }
    },
  };
}
