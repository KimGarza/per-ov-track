export async function rejectFlaggedSignup(client, emailKey) {
  if (!emailKey) return;
  const { rows } = await client.query(
    'SELECT 1 FROM account_signup_flags WHERE email_key=$1 AND cleared_at IS NULL', [emailKey],
  );
  if (rows.length) throw Object.assign(new Error('Signup review required'), { code: 'SIGNUP_REVIEW_REQUIRED' });
}

export async function flagRepeatedSignup(client, emailKey) {
  if (!emailKey) return;
  await client.query(`
    WITH latest AS (
      SELECT cleared_at FROM account_signup_flags WHERE email_key=$1
    ), repeats AS (
      SELECT c.occurred_at FROM account_lifecycle_history c
      WHERE c.email_key=$1 AND c.event='created'
        AND c.occurred_at>GREATEST(NOW()-INTERVAL '365 days',COALESCE((SELECT cleared_at FROM latest),'-infinity'))
        AND EXISTS (SELECT 1 FROM account_lifecycle_history d
          WHERE d.email_key=c.email_key AND d.event='deleted' AND d.occurred_at<=c.occurred_at)
    )
    INSERT INTO account_signup_flags(email_key)
    SELECT $1 FROM repeats HAVING COUNT(*) FILTER(WHERE occurred_at>NOW()-INTERVAL '30 days')>=3 OR COUNT(*)>=5
    ON CONFLICT(email_key) DO UPDATE SET flagged_at=NOW(),cleared_at=NULL
    WHERE account_signup_flags.cleared_at IS NOT NULL`, [emailKey]);
}
