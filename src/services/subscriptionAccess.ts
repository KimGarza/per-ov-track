import { isDevelopmentBrowser } from './developmentAccess';

export type AccessStatus = { active: boolean; expiresAt: string | null };

export async function resolveSubscriptionAccess(token: string | undefined, verify: () => Promise<AccessStatus>): Promise<AccessStatus | null> {
  if (!token) return null;
  // Local UI testing must not depend on RevenueCat, AWS, or CORS being available.
  // This grants no production API permission; cloud writes still require server authorization.
  if (isDevelopmentBrowser()) return { active: true, expiresAt: new Date(Date.now() + 60 * 60 * 1000).toISOString() };
  return verify();
}
