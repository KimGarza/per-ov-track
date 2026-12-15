import { ApiError, apiGet, apiPost } from './api';
import { AuthenticationError } from './cognito';
import { normalizeEmail } from '@/utils/authValidation';

type RecoveryPurpose = "reset" | "signup";
type RecoveryAction = "start" | "verify" | "complete";
type SignInMethod = "native" | "google" | "apple";

const accountRecoveryPath = '/users/me/password-reset';

export function getPasswordSignInMethods(token: string) {
  return apiGet<{ methods: SignInMethod[] }>(accountRecoveryPath, { token });
}

function retryText(seconds: number) {
  return seconds < 60 ? `${seconds} sec` : `${Math.ceil(seconds / 60)} min`;
}

async function recover<T>(action: RecoveryAction, email: string, purpose: RecoveryPurpose, fields: object, token?: string) {
  try {
    return await apiPost<T>(`${token ? accountRecoveryPath : '/auth/password-reset'}/${action}`,
      token ? fields : { ...fields, email: normalizeEmail(email), purpose },
      { token, timeoutMs: action === "verify" ? undefined : 18000 });
  } catch (error) {
    if (error instanceof ApiError && error.status === 429) {
      const wait = error.retryAfterSeconds;
      throw new AuthenticationError('RecoveryRateLimited',
        wait ? `Too many requests. Try again in ${retryText(wait)}.` : 'Too many requests. Please wait before trying again.');
    }
    if (token && error instanceof ApiError && error.status === 409)
      throw new AuthenticationError('RecoveryUnavailable', 'Password sign-in could not be verified for this account.');
    throw error;
  }
}

export async function requestRecoveryCode(email: string, purpose: RecoveryPurpose = "reset", token?: string, ageTicket?: string) {
  try {
    const result = await recover<{ requested: boolean; retryAfterSeconds?: number }>('start', email, purpose,
      purpose === "signup" && ageTicket ? { ageTicket } : {}, token);
    if (!result.requested && typeof result.retryAfterSeconds === 'number' && result.retryAfterSeconds >= 1) {
      throw new AuthenticationError(
        'RecoveryInProgress',
        `A verified password request is already open. Finish it where you entered the code, or try again in ${retryText(result.retryAfterSeconds)}.`,
      );
    }
    return result;
  } catch (error) {
    if (error instanceof ApiError && error.status === 503)
      throw new AuthenticationError('RecoveryUnavailable', 'We couldn’t send a verification code. Try again shortly.');
    throw error;
  }
}

export async function verifyRecoveryCode(email: string, code: string, purpose: RecoveryPurpose, token?: string) {
  try {
    const { grant } = await recover<{ grant: string }>('verify', email, purpose, { code: code.trim() }, token);
    if (typeof grant !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(grant))
      throw new AuthenticationError('RecoveryUnavailable', 'Could not verify the code. Please try again.');
    return grant;
  } catch (error) {
    if (error instanceof ApiError && error.status === 400)
      throw new AuthenticationError('InvalidRecoveryCode', 'That code is incorrect, expired, or already used.');
    throw error;
  }
}

export async function completePasswordRecovery(email: string, grant: string, password: string, purpose: RecoveryPurpose, token?: string) {
  try {
    await recover('complete', email, purpose, { grant, password }, token);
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
  async function verify(address: string, input: string, purpose: RecoveryPurpose = "reset", token?: string) {
    const email = normalizeEmail(address);
    const code = input.trim();
    if (verified?.email !== email || verified.code !== code || verified.purpose !== purpose)
      verified = { email, code, purpose, grant: await verifyRecoveryCode(email, code, purpose, token) };
    return verified;
  }
  return {
    verify,
    clear() { verified = undefined; },
    async complete(address: string, input: string, password: string, purpose: RecoveryPurpose = "reset", token?: string) {
      const { email, grant } = await verify(address, input, purpose, token);
      try {
        await completePasswordRecovery(email, grant, password, purpose, token);
        verified = undefined;
      } catch (error) {
        if (error instanceof AuthenticationError && error.code === 'InvalidResetGrant')
          verified = undefined;
        throw error;
      }
    },
  };
}
