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
  accessKind?: 'subscription' | 'free' | 'none';
  freeAccessEndsAt?: string | null;
  serverNow?: string;
  planPromptSeen?: boolean;
  billingId?: string;
};
export async function resolveSubscriptionAccess(
  token: string | undefined,
  verify: () => Promise<AccessStatus>,
): Promise<AccessStatus | null> {
  if (!token) return null;
  return verify();
}
