export function allowsSubscriptionPreview(env, database, family) {
  return ((env === 'dev' && database === 'crimrhyth_dev') || (env === 'stage' && database === 'crimrhyth_stage')) && typeof family === 'string' &&
    /^[\w-]{1,128}$/.test(family);
}

export async function subscriptionPreview(db, subject, family, plan) {
  if (plan !== undefined) {
    if (!['monthly', 'annual'].includes(plan)) return null;
    await db.query(
      `INSERT INTO dev_subscription_previews(user_id,session_family,plan,expires_at)
       SELECT id,$2,$3,NOW()+CASE WHEN $3='monthly' THEN INTERVAL '1 month' ELSE INTERVAL '1 year' END FROM users
       WHERE cognito_sub=$1 AND account_status='active' AND email_verified
       ON CONFLICT(user_id,session_family) DO UPDATE SET plan=EXCLUDED.plan,expires_at=EXCLUDED.expires_at,canceled_at=NULL`,
      [subject, family, plan],
    );
  }
  const { rows: [preview] } = await db.query(
    `SELECT p.plan AS "previewPlan",p.canceled_at IS NOT NULL AS "previewCanceled",p.expires_at AS "expiresAt",u.billing_id AS "billingId",NOW() AS "serverNow"
     FROM dev_subscription_previews p JOIN users u ON u.id=p.user_id
     WHERE u.cognito_sub=$1 AND u.account_status='active' AND u.email_verified
       AND p.session_family=$2 AND p.expires_at>NOW()`,
    [subject, family],
  );
  return preview ? {
    ...preview,
    active: true,
    accessKind: 'subscription',
    subscriptionActive: true,
    planPromptSeen: true,
  } : null;
}

export async function changeSubscriptionPreview(db, subject, family, action) {
  const sql = action === 'cancel'
    ? `UPDATE dev_subscription_previews p SET canceled_at=COALESCE(p.canceled_at,NOW())
       FROM users u WHERE p.user_id=u.id AND u.cognito_sub=$1 AND p.session_family=$2 AND p.expires_at>NOW()`
    : `DELETE FROM dev_subscription_previews p USING users u
       WHERE p.user_id=u.id AND u.cognito_sub=$1 AND p.session_family=$2`;
  return (await db.query(sql, [subject, family])).rowCount > 0;
}
