import { authConfig, toSession, type Session } from './auth';
import { normalizeEmail } from '@/utils/authValidation';

export class AuthenticationError extends Error {
  constructor(public code: string, message: string) { super(message); }
}
const errors: Record<string, string> = {
  UserLambdaValidationException: 'Unable to create an account right now. Please wait and try again.',
  UsernameExistsException: 'An account already exists. Sign in or reset your password.',
  UserNotConfirmedException: 'Verify your email before signing in.',
  NotAuthorizedException: 'The email or password is incorrect.',
  UserNotFoundException: 'The email or password is incorrect.',
  CodeMismatchException: 'That code is incorrect. Check your email and try again.',
  ExpiredCodeException: 'That code has expired. Request a new code.',
  InvalidPasswordException: 'Your password does not meet the requirements below.',
  LimitExceededException: 'Too many attempts. Please wait before trying again.',
  TooManyRequestsException: 'Too many attempts. Please wait before trying again.',
  PasswordResetRequiredException: 'Reset your password before signing in.',
};
export async function cognitoRequest<T = Record<string, unknown>>(action: string, payload: Record<string, unknown>): Promise<T> {
  const { clientId, region } = authConfig();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(`https://cognito-idp.${region}.amazonaws.com/`, {
      method: 'POST', headers: { 'Content-Type': 'application/x-amz-json-1.1', 'X-Amz-Target': `AWSCognitoIdentityProviderService.${action}` },
      body: JSON.stringify({ ClientId: clientId, ...payload }), signal: controller.signal,
    });
    const result = await response.json();
    if (!response.ok) {
      const code = String(result.__type ?? 'AuthenticationFailed').split('#').at(-1)!;
      throw new AuthenticationError(code, errors[code] ?? 'Unable to complete this request. Please try again.');
    }
    return result as T;
  } catch (error) {
    if (error instanceof AuthenticationError) throw error;
    throw new AuthenticationError('ConnectionFailed', 'Could not connect. Check your connection and try again.');
  } finally { clearTimeout(timeout); }
}
export const createEmailAccount = (email: string, password: string) => cognitoRequest<{ Session?: string }>('SignUp', { Username: normalizeEmail(email), Password: password, UserAttributes: [{ Name: 'email', Value: normalizeEmail(email) }] });
export const confirmEmailAccount = (email: string, code: string, session?: string) =>
  cognitoRequest<{ Session?: string }>('ConfirmSignUp', {
    Username: normalizeEmail(email), ConfirmationCode: code.trim(), ...(session && { Session: session }),
  });
export const resendEmailCode = (email: string) => cognitoRequest('ResendConfirmationCode', { Username: normalizeEmail(email) });
export const requestPasswordReset = (email: string) => cognitoRequest('ForgotPassword', { Username: normalizeEmail(email) });
export const confirmPasswordReset = (email: string, code: string, password: string) => cognitoRequest('ConfirmForgotPassword', { Username: normalizeEmail(email), ConfirmationCode: code.trim(), Password: password });
type SignInResult = {
  ChallengeName?: string;
  AuthenticationResult?: { AccessToken: string; IdToken: string; RefreshToken?: string; ExpiresIn: number };
};

export function emailSignIn(email: string, password: string) {
  return finishEmailAuth({
    AuthFlow: 'USER_PASSWORD_AUTH', AuthParameters: { USERNAME: normalizeEmail(email), PASSWORD: password },
  });
}

export function signInAfterConfirmation(email: string, session: string) {
  return finishEmailAuth({
    AuthFlow: 'USER_AUTH', AuthParameters: { USERNAME: normalizeEmail(email) }, Session: session,
  });
}

async function finishEmailAuth(payload: Record<string, unknown>): Promise<Session> {
  const result = await cognitoRequest<SignInResult>('InitiateAuth', payload);
  if (result.ChallengeName) throw new AuthenticationError('ChallengeRequired', 'This account needs an additional verification step. Please contact support.');
  const tokens = result.AuthenticationResult;
  if (!tokens?.IdToken || !tokens.AccessToken) throw new AuthenticationError('MissingTokens', 'Sign-in could not be completed. Please try again.');
  return toSession({ accessToken: tokens.AccessToken, idToken: tokens.IdToken, refreshToken: tokens.RefreshToken, expiresIn: tokens.ExpiresIn } as Parameters<typeof toSession>[0]);
}
