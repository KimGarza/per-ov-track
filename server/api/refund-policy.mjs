import { createHmac } from 'node:crypto';
const twoDays = 48 * 60 * 60 * 1000;

// The account's keyed trial identity is already available across deletion and
// re-registration. Store only keyed transaction IDs and refund timestamps.
export async function refundPolicy(client, { emailKey, secret, status, now }) {
  let limited = false;
  if (emailKey && secret) {
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 20261220))', [emailKey]);
    for (const refund of status?.refunds ?? []) {
      const key = createHmac('sha256', secret).update('billing-refund:' + refund.store + ':' + refund.transactionId).digest('hex');
      await client.query(`
        INSERT INTO billing_refund_history(email_key,transaction_key,refunded_at)
        VALUES($1,$2,$3) ON CONFLICT(transaction_key) DO NOTHING`,
        [emailKey, key, refund.refundedAt]);
    }
    await client.query(`INSERT INTO billing_refund_limits(email_key)
      SELECT $1 FROM billing_refund_history WHERE email_key=$1 AND refunded_at>NOW()-INTERVAL '365 days'
      GROUP BY email_key HAVING COUNT(*)>=3 ON CONFLICT DO NOTHING`, [emailKey]);
    const { rows } = await client.query(`
      SELECT 1 FROM billing_refund_limits r WHERE email_key=$1
      AND NOT EXISTS (SELECT 1 FROM support_refund_restriction_overrides o WHERE o.email_key=r.email_key)
    `, [emailKey]);
    limited = rows.length > 0;
    await client.query("DELETE FROM billing_refund_history WHERE email_key=$1 AND refunded_at<=NOW()-INTERVAL '365 days'", [emailKey]);
    if (limited) await client.query('DELETE FROM billing_refund_history WHERE email_key=$1', [emailKey]);
  }
  const purchase = Date.parse(status?.purchaseAt ?? ''), clock = new Date(now).getTime();
  const ends = Number.isFinite(purchase) && purchase <= clock ? purchase + twoDays : null;
  return {
    billingStore: status?.billingStore ?? null,
    renewalCanceled: status?.renewalCanceled === true,
    refundPolicyLimited: limited,
    refundWindowEndsAt: ends !== null ? new Date(ends).toISOString() : null,
    refundWindowOpen: !!(status?.active && status?.sandbox === false && !status?.refunded && !limited && ends !== null && clock <= ends),
  };
}
