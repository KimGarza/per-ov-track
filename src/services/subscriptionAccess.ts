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
  billingVerificationUnavailable?: boolean;
  billingDiagnostic?: string;
  accessKind?: 'subscription' | 'free' | 'none';
  freeAccessEndsAt?: string | null;
  serverNow?: string;
  planPromptSeen?: boolean;
  billingId?: string;
  testStoreSdkKey?: string;
  billingStore?: "app_store" | "play_store" | null;
  renewalCanceled?: boolean;
  refundPolicyLimited?: boolean;
  refundWindowEndsAt?: string | null;
  refundWindowOpen?: boolean;
};
export async function resolveSubscriptionAccess(
  token: string | undefined,
  verify: () => Promise<AccessStatus>,
): Promise<AccessStatus | null> {
  if (!token) return null;
  return verify();
}

/** Free-window eligibility is derived from the verified access state, never the device clock. */
export function hasFreeAccess(access: AccessStatus | null): boolean {
  return access?.active === true && access.accessKind === 'free' && !access.billingVerificationUnavailable;
}
