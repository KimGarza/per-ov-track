import { accountForSubject, emailAccessKey, verifiedEmail } from './accounts.mjs';
import { consumeDeletionGrant, verifyDeletionEmail } from './account-deletion-verification.mjs';
import { finishDeletion, requestDeletion } from './account-deletion.mjs';

const adminEmail = 'support@crimsonrhythm.app';
const protectedTester = 'testeraccount@crimsonrhythm.app';
const validSubject = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(value);
const validTicket = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);

function audit(client, actor, target, action) {
  return client.query(
    'INSERT INTO support_admin_activity(actor_subject,target_subject,action) VALUES($1,$2,$3)',
    [actor, target, action],
  );
}

async function atomic(db, work) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}

export async function handleSupportAdmin({
  method, path, event, claims, authSubject, tokenFamily, getDb, recoveryBody, recoveryServices,
  deleteIdentity, json,
}) {
  const route = path.match(/(?:^|\/)support-admin\/(users|tickets|activity|clear-restriction|ticket-status|delete-code|delete-verify|delete-user)$/)?.[1];
  if (!route) return null;
  if (!verifiedEmail(claims.email_verified) || claims.email?.trim().toLowerCase() !== adminEmail || !tokenFamily)
    return json(403, { error: 'Admin access required' });

  try {
    const db = await getDb();
    const admin = await accountForSubject(db, authSubject);
    if (!admin?.email_verified || admin.email?.trim().toLowerCase() !== adminEmail || admin.account_status !== 'active')
      return json(403, { error: 'Admin access required' });

    if (method === 'GET' && route === 'users') {
      const cursor = event.queryStringParameters?.cursor ?? '';
      if (cursor !== '' && !validSubject(cursor)) return json(400, { error: 'Invalid cursor' });
      const { rows } = await db.query(`
        SELECT u.cognito_sub AS subject,u.email,u.account_status AS status,
          t.tickets,t.open,t.active,t.closed
        FROM users u
        CROSS JOIN LATERAL (
          SELECT count(*)::int AS tickets,
            (count(*) FILTER (WHERE admin_status='open'))::int AS open,
            (count(*) FILTER (WHERE admin_status='active'))::int AS active,
            (count(*) FILTER (WHERE admin_status='closed'))::int AS closed
          FROM support_messages WHERE cognito_sub=u.cognito_sub
        ) t
        WHERE u.cognito_sub>$1 ORDER BY u.cognito_sub LIMIT 26`, [cursor]);
      const users = rows.slice(0, 25);
      const { secret } = await recoveryServices(db, true);
      const keys = users.map(user => user.email ? emailAccessKey(user.email, secret) : null);
      const restrictions = await db.query(`
        SELECT email_key,'signup' AS kind
        FROM account_signup_flags WHERE cleared_at IS NULL AND email_key=ANY($1::text[])
        UNION ALL
        SELECT r.email_key,'refund' FROM billing_refund_limits r
        WHERE r.email_key=ANY($1::text[]) AND NOT EXISTS (
          SELECT 1 FROM support_refund_restriction_overrides o WHERE o.email_key=r.email_key
        )`, [keys.filter(Boolean)]);
      return json(200, { users: users.map((user, index) => ({
        ...user,
        restrictions: restrictions.rows.filter(row => row.email_key === keys[index]).map(row => row.kind),
        protected: user.subject === admin.cognito_sub || user.email?.trim().toLowerCase() === protectedTester,
      })), next: rows.length > 25 ? users.at(-1).subject : null });
    }

    if (method === 'GET' && route === 'activity') {
      const { rows } = await db.query(`
        SELECT id,actor_subject,target_subject,action,created_at FROM support_admin_activity
        ORDER BY id DESC LIMIT 50`);
      return json(200, { activity: rows });
    }

    if (method === 'GET' && route === 'tickets') {
      const { subject, before } = event.queryStringParameters ?? {};
      if (!validSubject(subject) || (before && !validTicket(before))) return json(400, { error: 'Invalid ticket filter' });
      const { rows } = await db.query(`
        SELECT id,category,message,admin_status AS status,created_at FROM support_messages
        WHERE cognito_sub=$1 AND ($2::uuid IS NULL OR id<$2)
        ORDER BY id DESC LIMIT 26`, [subject, before ?? null]);
      return json(200, { tickets: rows.slice(0, 25), next: rows.length > 25 ? rows[24].id : null });
    }

    if (method !== 'POST') return json(405, { error: 'Method unavailable' });
    let input;
    try { input = recoveryBody(event); } catch { return json(400, { error: 'Invalid admin request' }); }
    if (!validSubject(input.subject)) return json(400, { error: 'Choose an account' });
    const target = await accountForSubject(db, input.subject);
    if (!target || target.cognito_sub !== input.subject) return json(404, { error: 'Account unavailable' });

    if (route === 'ticket-status') {
      if (!validTicket(input.ticket) || !['open', 'active', 'closed'].includes(input.status))
        return json(400, { error: 'Invalid ticket status' });
      const updated = await atomic(db, async client => {
        const result = await client.query(
          'UPDATE support_messages SET admin_status=$3 WHERE id=$1 AND cognito_sub=$2',
          [input.ticket, target.cognito_sub, input.status],
        );
        if (result.rowCount) await audit(client, authSubject, target.cognito_sub, 'ticket-' + input.status);
        return result.rowCount;
      });
      return updated ? json(200, { ok: true }) : json(404, { error: 'Ticket unavailable' });
    }

    const { secret, send } = await recoveryServices(db, true);
    if (route === 'clear-restriction') {
      if (!target.email) return json(409, { error: 'No email restriction to clear' });
      const key = emailAccessKey(target.email, secret);
      await atomic(db, async client => {
        await client.query('UPDATE account_signup_flags SET cleared_at=NOW() WHERE email_key=$1 AND cleared_at IS NULL', [key]);
        await client.query(`
          INSERT INTO support_refund_restriction_overrides(email_key)
          SELECT email_key FROM billing_refund_limits WHERE email_key=$1
          ON CONFLICT DO NOTHING`, [key]);
        await audit(client, authSubject, target.cognito_sub, 'clear-restriction');
      });
      return json(200, { ok: true });
    }

    if (!['delete-code', 'delete-verify', 'delete-user'].includes(route))
      return json(405, { error: 'Method unavailable' });
    if (target.id === admin.id || target.email?.trim().toLowerCase() === protectedTester)
      return json(403, { error: 'This account is protected from admin deletion' });
    const session = [authSubject, tokenFamily, 'support-admin-delete', target.cognito_sub];
    if (route !== 'delete-user') {
      const result = await verifyDeletionEmail({
        db, secret, userId: admin.id, session, send, resolveEmail: () => adminEmail,
        action: route === 'delete-code' ? 'start' : 'verify', code: input.code,
      });
      return json(result.status, result.body);
    }
    if (typeof input.grant !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(input.grant))
      return json(403, { error: 'Verify the emailed code first' });
    const requested = await requestDeletion(db, target.cognito_sub, null, {
      queueBilling: process.env.APP_ENV === 'prod',
      authorize: async client => {
        if (!await consumeDeletionGrant(client, { secret, session, grant: input.grant, accountSubject: admin.cognito_sub }))
          return false;
        await audit(client, authSubject, target.cognito_sub, 'delete-user-requested');
        return true;
      },
    });
    if (requested === false) return json(403, { error: 'Verification expired. Request a new code.' });
    const deleted = await finishDeletion(db, target.cognito_sub, deleteIdentity).catch(() => false);
    return json(deleted ? 200 : 202, { deleted, pending: !deleted });
  } catch (error) {
    console.error('Support admin request failed', { route, name: error.name, code: error.code });
    return json(503, { error: 'Admin operation unavailable. Try again.' });
  }
}
