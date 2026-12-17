import { randomUUID } from 'node:crypto';
export async function receiveSupport(db, sub, input) {
  const categories = [
    'Feedback',
    'Technical issue',
    'Account issue',
    'Billing',
    'Other',
  ];
  if (
    !input ||
    !categories.includes(input.category) ||
    (input.name !== undefined && (typeof input.name !== 'string' || input.name.length>80 || /[\u0000-\u001f\u007f]/u.test(input.name))) ||
    typeof input.message !== 'string' ||
    !input.message.trim() ||
    input.message.length > 4000 ||
    typeof input.operationId !== 'string' ||
    !/^[a-zA-Z0-9-]{16,80}$/.test(input.operationId)
  )
    return {
      status: 400,
      body: {
        error: 'Select a topic and write a message (up to 4000 characters).',
      },
    };
  const id = randomUUID();
  const r = await db.query(
    `INSERT INTO support_messages(id,cognito_sub,category,message,reply_email,status,operation_id,reply_name)
 SELECT $1,cognito_sub,$3,$4,email,'pending',$5,$6 FROM (SELECT cognito_sub,email FROM users WHERE cognito_sub=$2 AND account_status='active' FOR UPDATE) account
 ON CONFLICT(cognito_sub,operation_id) DO NOTHING RETURNING id`,
    [id, sub, input.category, input.message.trim(), input.operationId, input.name?.trim() || null],
  );
  const existing =
    r.rows[0] ??
    (
      await db.query(
        'SELECT id,category,message,reply_name FROM support_messages WHERE cognito_sub=$1 AND operation_id=$2',
        [sub, input.operationId],
      )
    ).rows[0];
  if (!existing) return { status: 404, body: { error: 'Account unavailable' } };
  if (
    existing.message &&
    (existing.message !== input.message.trim() ||
      existing.category !== input.category || existing.reply_name !== (input.name?.trim() || null))
  )
    return { status: 409, body: { error: 'Operation ID already used' } };
  return {
    status: 202,
    body: { received: true, reference: existing.id, delivery: 'pending' },
  };
}
export async function deliverSupport(db, send) {
  // Lease records before network delivery. SES is at-least-once if acknowledgment is lost.
  const messages =
    await db.query(`UPDATE support_messages SET attempts=attempts+1,retry_after=NOW()+INTERVAL '5 minutes'
 WHERE id IN (SELECT id FROM support_messages WHERE status='pending' AND retry_after<=NOW() AND attempts<12 ORDER BY created_at LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *`);
  for (const m of messages.rows) {
    try {
      await send(m);
      await db.query(
        "UPDATE support_messages SET status='sent',sent_at=NOW() WHERE id=$1",
        [m.id],
      );
    } catch (error) {
      console.error('Support delivery deferred', { name: error.name });
    }
  }
  // Minimal retention default; keep pending requests for manual investigation up to the same limit.
  await db.query(
    "DELETE FROM support_messages WHERE created_at<NOW()-INTERVAL '90 days'",
  );
  return { processed: messages.rows.length };
}
