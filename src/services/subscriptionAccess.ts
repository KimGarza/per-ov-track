import { isDevelopmentBrowser } from './developmentAccess';

export type AccessStatus = {
  offlineMode?: boolean;
  previewCanceled?: boolean;
  previewPlan?: "monthly" | "annual";
  termsAccepted?: boolean;
  termsUpdateRequired?: boolean;
  offline?: { payload: string; signature: string; publicKey: string };
  active: boolean;
  expiresAt: string | null;
  subscriptionActive?: boolean;
  accessKind?: 'subscription' | 'free' | 'development' | 'none';
  freeAccessEndsAt?: string | null;
  serverNow?: string;
  planPromptSeen?: boolean;
  billingId?: string;
};
export const developmentAccess = (): AccessStatus => ({
  active: true,
  expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  accessKind: 'development',
  planPromptSeen: true,
});
export async function resolveSubscriptionAccess(
  token: string | undefined,
  verify: () => Promise<AccessStatus>,
): Promise<AccessStatus | null> {
  if (!token) return null;
  // This opens only the local debug UI, never a production API permission.
  if (isDevelopmentBrowser()) return developmentAccess();
  return verify();
}
