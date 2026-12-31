// Called only after Cognito authentication. Never accept an app_user_id from the client.
const stores = ['app_store', 'play_store'];
const approvedProducts = {
  app_store: new Set(['crimson_monthly', 'crimson_yearly']),
  play_store: new Set(['crimson_rhythm_access:monthly', 'crimson_rhythm_access:yearly']),
  test_store: new Set(['subscription_monthly_no_trial', 'yearly_subscription_no_trial']),
};

// V1 uses the Google subscription ID as the subscriptions-map key and
// returns the purchased base plan separately in product_plan_identifier.
// Accept an explicit full identifier as well, but never an unverified plan.
function approvedProductId(productId, sub) {
  if (typeof productId !== 'string' || !sub) return undefined;
  const allowed = Object.hasOwn(approvedProducts, sub.store) ? approvedProducts[sub.store] : undefined;
  if (!allowed) return undefined;
  const plan = sub.product_plan_identifier;
  if (sub.store === 'play_store' && plan != null) {
    if (typeof plan !== 'string' || !plan || plan.includes(':')) return undefined;
    const [base, suffix] = productId.split(':');
    if (productId.includes(':') && productId !== `${base}:${plan}`) return undefined;
    if (suffix !== undefined && suffix !== plan) return undefined;
    productId = `${base}:${plan}`;
  } else if (sub.store !== 'play_store' && plan != null) return undefined;
  return allowed.has(productId) ? productId : undefined;
}

function entitlementSubscription(data, entitlement) {
  if (!entitlement || typeof entitlement.product_identifier !== 'string') return undefined;
  const id = entitlement.product_identifier;
  const plan = entitlement.product_plan_identifier;
  if (plan != null && (typeof plan !== 'string' || !plan || plan.includes(':'))) return undefined;
  const expected = plan == null ? id : id.includes(':') ? id : `${id}:${plan}`;
  if (plan != null && id.includes(':') && id !== `${id.split(':')[0]}:${plan}`) return undefined;
  const matches = Object.entries(data.subscriptions).flatMap(([key, sub]) => {
    const productId = approvedProductId(key, sub);
    if (!productId) return [];
    if (productId === expected ||
        (plan == null && sub.store === 'play_store' && id === productId.split(':')[0]))
      return [{ subscription: sub, productId }];
    return [];
  });
  // Never infer which subscription is entitled when two plans are ambiguous.
  return matches.length === 1 ? matches[0] : undefined;
}

function billingFailure(code, message) {
  const error = new Error(message);
  error.name = code;
  error.code = code;
  return error;
}
async function subscriber({ userId, apiKey, fetchImpl = fetch }) {
  if (!userId || !apiKey) throw billingFailure('BILLING_PROVIDER_CONFIGURATION', 'Billing is not configured');
  const response = await fetchImpl(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) throw billingFailure([401, 403].includes(response.status) ? 'BILLING_PROVIDER_CONFIGURATION' : 'BILLING_PROVIDER_UNAVAILABLE', 'Billing provider unavailable');
  const data = await response.json();
  if (!data?.subscriber?.entitlements || !data.subscriber.subscriptions) throw billingFailure('BILLING_PROVIDER_RESPONSE', 'Invalid billing response');
  return data.subscriber;
}

export async function fetchBillingStatus({ userId, apiKey, fetchImpl = fetch, now = Date.now(), testOnly = false, allowSandbox = false }) {
  const data = await subscriber({ userId, apiKey, fetchImpl });
  // Only actual store-reported refunds of paid, known products count. Ordinary
  // cancellation, a failed payment, a trial, or a sandbox event is not a strike.
  const production = Object.entries(data.subscriptions).filter(([id, sub]) =>
    approvedProductId(id, sub) && sub?.is_sandbox === false && stores.includes(sub.store));
  const refunds = production.filter(([, sub]) =>
    typeof sub.store_transaction_id === 'string' && sub.store_transaction_id.length <= 300 &&
    sub.period_type !== 'trial' && Number.isFinite(Date.parse(sub.purchase_date ?? '')) &&
    Number.isFinite(Date.parse(sub.refunded_at ?? '')) &&
    Date.parse(sub.refunded_at) >= Date.parse(sub.purchase_date) && Date.parse(sub.refunded_at) <= now)
    .map(([, sub]) => ({ store: sub.store, transactionId: sub.store_transaction_id, refundedAt: sub.refunded_at }));
  const entitlement = data.entitlements.premium;
  const fallback = production.sort((a, b) =>
    (Date.parse(b[1].purchase_date ?? '') || 0) - (Date.parse(a[1].purchase_date ?? '') || 0))[0]?.[1];
  const entitled = entitlementSubscription(data, entitlement);
  const subscription = entitled?.subscription;
  const testSubscription = subscription?.is_sandbox === true || subscription?.store === 'test_store';
  const eligibleSubscription = subscription && (testOnly
    ? testSubscription
    : (allowSandbox && testSubscription) || (subscription.is_sandbox === false && stores.includes(subscription.store)));
  const visibleStore = eligibleSubscription && stores.includes(subscription.store) ? subscription : testOnly ? undefined : fallback;
  const purchaseAt = visibleStore && visibleStore.period_type !== 'trial' &&
    Number.isFinite(Date.parse(visibleStore.purchase_date ?? '')) && Date.parse(visibleStore.purchase_date) <= now
    ? visibleStore.purchase_date : null;
  const policy = { billingStore: visibleStore?.store ?? null, purchaseAt,
    renewalCanceled: !!visibleStore?.unsubscribe_detected_at, refunded: !!visibleStore?.refunded_at, refunds };
  if (!entitlement || !eligibleSubscription || subscription.refunded_at)
    return { active: false, expiresAt: null, ...policy,
      billingDiagnostic: !entitlement ? 'BILLING_ENTITLEMENT_MISSING' : !entitled ? 'BILLING_PRODUCT_UNVERIFIED' :
        !eligibleSubscription ? 'BILLING_ENVIRONMENT_MISMATCH' : 'BILLING_REFUNDED' };
  const expiry = entitlement.expires_date;
  const grace = entitlement.grace_period_expires_date ?? subscription.grace_period_expires_date;
  const expiration = Date.parse(expiry ?? ''), graceExpiration = Date.parse(grace ?? '');
  const active = Number.isFinite(expiration) && expiration > now || Number.isFinite(graceExpiration) && graceExpiration > now;
  return { active, expiresAt: active && graceExpiration > now && (!Number.isFinite(expiration) || graceExpiration > expiration)
    ? grace : expiry ?? null, sandbox: testSubscription, store: subscription.store,
    productId: entitled.productId, ...policy, ...(!active && { billingDiagnostic: "BILLING_EXPIRED" }) };
}

// Calls the documented RevenueCat cancellation operation for live Google Play
// subscriptions. No refund, revoke, or Apple mutation is performed.
export async function cancelDeletedAccountRenewals({ userId, apiKey, fetchImpl = fetch, now = Date.now() }) {
  const data = await subscriber({ userId, apiKey, fetchImpl });
  for (const [productId, sub] of Object.entries(data.subscriptions)) {
    if (!approvedProductId(productId, sub) || sub?.store !== 'play_store' || sub.is_sandbox !== false ||
        sub.unsubscribe_detected_at) continue;
    const expiration = Math.max(Date.parse(sub.expires_date ?? '') || 0, Date.parse(sub.grace_period_expires_date ?? '') || 0);
    if (expiration <= now && !sub.billing_issues_detected_at) continue;
    if (typeof sub.store_transaction_id !== 'string' || !sub.store_transaction_id || sub.store_transaction_id.length > 300)
      throw new Error('Subscription transaction unavailable');
    const response = await fetchImpl(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(userId)}/subscriptions/${encodeURIComponent(sub.store_transaction_id)}/cancel`, {
      method: 'POST', headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('Subscription cancellation not confirmed');
  }
  return { completed: true };
}

