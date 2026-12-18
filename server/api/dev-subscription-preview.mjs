export function allowsSubscriptionPreview(env, database, family) {
  return env === 'dev' && database === 'crimrhyth_dev' && typeof family === 'string' &&
    /^[\w-]{1,128}$/.test(family);
}

export async function subscriptionPreview(db, subject, family, plan) {
  if (plan !== undefined) {
    if (!['monthly', 'annual'].includes(plan)) return null;
    await db.query(
      `INSERT INTO dev_subscription_previews(user_id,session_family,plan,expires_at)
       SELECT id,$2,$3,NOW()+INTERVAL '30 days' FROM users
       WHERE cognito_sub=$1 AND account_status='active' AND email_verified
       ON CONFLICT(user_id,session_family) DO UPDATE SET plan=EXCLUDED.plan,expires_at=EXCLUDED.expires_at`,
      [subject, family, plan],
    );
  }
  const { rows: [preview] } = await db.query(
    `SELECT p.plan AS "previewPlan",p.expires_at AS "expiresAt",u.billing_id AS "billingId",NOW() AS "serverNow"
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
