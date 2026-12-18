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
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows: [account] } = await client.query(
      "SELECT email FROM users WHERE cognito_sub=$1 AND account_status='active' FOR UPDATE", [sub],
    );
    if (!account) {
      await client.query('ROLLBACK');
      return { status: 404, body: { error: 'Account unavailable' } };
    }
    const name = input.name?.trim() || null;
    const message = input.message.trim();
    const { rows: [existing] } = await client.query(
      'SELECT id,category,message,reply_name FROM support_messages WHERE cognito_sub=$1 AND operation_id=$2',
      [sub, input.operationId],
    );
    if (existing && (existing.message !== message || existing.category !== input.category || existing.reply_name !== name)) {
      await client.query('ROLLBACK');
      return { status: 409, body: { error: 'Operation ID already used' } };
    }
    if (existing) {
      await client.query('COMMIT');
      return { status: 202, body: { received: true, reference: existing.id, delivery: 'pending' } };
    }
    const { rows: [limit] } = await client.query(`
      SELECT count(*)::int AS count, ceil(extract(epoch FROM
        (min(created_at)+INTERVAL '24 hours'-statement_timestamp())))::int AS retry_seconds
      FROM support_messages WHERE cognito_sub=$1
        AND created_at>statement_timestamp()-INTERVAL '24 hours'`, [sub]);
    if (limit.count >= 3) {
      await client.query('ROLLBACK');
      return { status: 429, body: { error: 'Support ticket limit reached', retryAfterSeconds: Math.max(1, limit.retry_seconds) } };
    }
    const id = randomUUID();
    await client.query(`INSERT INTO support_messages(id,cognito_sub,category,message,reply_email,status,operation_id,reply_name,created_at)
      VALUES($1,$2,$3,$4,$5,'pending',$6,$7,statement_timestamp())`,
      [id, sub, input.category, message, account.email, input.operationId, name]);
    await client.query('COMMIT');
    return { status: 202, body: { received: true, reference: id, delivery: 'pending' } };
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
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
