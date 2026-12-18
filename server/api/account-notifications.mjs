const purchaseHistory = {
  app_store: 'https://reportaproblem.apple.com/',
  play_store: 'https://play.google.com/store/account/orderhistory',
};

export function accountEmail({ kind, name, store, reference }) {
  const greeting = name ? `Hi ${name},\n\n` : '';
  if (kind === 'welcome') return {
    subject: 'Welcome to Crimson Rhythm',
    body: greeting + 'Thanks for joining Crimson Rhythm! We’re glad you’re here. You can reply to this email if you need help.',
  };
  if (kind === 'support') return {
    subject: 'We received your Crimson Rhythm message',
    body: greeting + `Thanks for reaching out! We aim to get back to you within 24–72 hours.\n\nReference: ${reference}`,
  };
  if (kind === 'subscription' && purchaseHistory[store]) return {
    subject: 'Thanks for subscribing to Crimson Rhythm',
    body: greeting + `Thanks for subscribing to Crimson Rhythm! You can find your official purchase receipt in your store’s purchase history:\n${purchaseHistory[store]}`,
  };
  throw new Error('Unknown account email');
}

export async function deliverAccountNotifications(db, send, recipient = null) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const { rows: [message] } = await db.query(`
      WITH next AS (
        SELECT n.user_id,n.kind,n.reference,u.email,CASE WHEN n.kind IN ('support','welcome') THEN n.name ELSE u.preferred_name END AS recipient_name
        FROM account_notifications n JOIN users u ON u.id=n.user_id
        WHERE n.sent_at IS NULL AND n.retry_at<=NOW() AND n.attempts<12
          AND u.account_status='active' AND u.email_verified AND u.email IS NOT NULL
          AND ($1::text IS NULL OR lower(u.email)=$1)
        ORDER BY n.retry_at,n.user_id LIMIT 1 FOR UPDATE OF n SKIP LOCKED
      )
      UPDATE account_notifications n SET attempts=n.attempts+1,retry_at=NOW()+INTERVAL '5 minutes'
      FROM next WHERE (n.user_id,n.kind,n.reference)=(next.user_id,next.kind,next.reference)
      RETURNING n.user_id,n.kind,n.reference,n.store,next.recipient_name AS name,next.email`, [recipient]);
    if (!message) return;
    try {
      await send({ email: message.email, ...accountEmail(message) });
      await db.query(`UPDATE account_notifications SET sent_at=NOW(),name=NULL
        WHERE user_id=$1 AND kind=$2 AND reference=$3`, [message.user_id, message.kind, message.reference]);
    } catch (error) {
      console.error('Account email deferred', { kind: message.kind, name: error.name });
    }
  }
}
