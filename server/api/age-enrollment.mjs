import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';

export const parentNoticeVersion = '2026-12-15';
const ageBands = new Set(['under13', '13to17', '18plus']);
const methods = new Set(['native', 'federated']);
const uuid = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i;
const tokenPattern = /^[\w-]{43}$/;
const codePattern = /^[\da-f-]{36}\.[\da-f]{32}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const enrollmentRequired = () => Object.assign(
  new Error('Complete the age and consent step before continuing.'),
  { code: 'AGE_ENROLLMENT_REQUIRED' },
);
const result = (status, body) => ({ status, body });

function email(value) {
  const normalized = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return normalized.length <= 254 && emailPattern.test(normalized) ? normalized : null;
}

function key(secret, purpose, value) {
  if (typeof secret !== 'string' || secret.length < 32) throw new Error('Age enrollment key unavailable');
  return createHmac('sha256', secret).update(JSON.stringify(['age-enrollment', purpose, value])).digest('hex');
}

function parentCode(secret, reference) {
  return reference + '.' + key(secret, 'parent-approval', reference).slice(0, 32);
}

async function withinLimit(db, secret, bucket, value, limit) {
  const { rowCount } = await db.query(
    `INSERT INTO auth_recovery_limits(key,hits,expires_at) VALUES($1,1,NOW()+INTERVAL '1 hour')
     ON CONFLICT(key) DO UPDATE SET hits=CASE WHEN auth_recovery_limits.expires_at<=NOW() THEN 1
       ELSE auth_recovery_limits.hits+1 END,
       expires_at=CASE WHEN auth_recovery_limits.expires_at<=NOW() THEN EXCLUDED.expires_at ELSE auth_recovery_limits.expires_at END
     WHERE auth_recovery_limits.expires_at<=NOW() OR auth_recovery_limits.hits<$2 RETURNING 1`,
    [key(secret, bucket, value), limit],
  );
  return rowCount > 0;
}

export async function enrollmentAction({ db, secret, input, ip, sendParentMail }) {
  if (!await withinLimit(db, secret, 'ip', ip, 30))
    return result(429, { retryAfterSeconds: 3600 });
  if (input.action === 'request-parent') {
    const parent = email(input.parentEmail);
    if (!parent) return result(400, { error: 'Enter a parent or guardian email address.' });
    if (!await withinLimit(db, secret, 'parent-email', parent, 3))
      return result(429, { retryAfterSeconds: 3600 });
    const reference = randomUUID();
    await db.query('INSERT INTO parent_consent_requests(id,parent_key,notice_version) VALUES($1,$2,$3)',
      [reference, key(secret, 'parent-email', parent), parentNoticeVersion]);
    try {
      await sendParentMail({ email: parent, reference });
    } catch (error) {
      await db.query('DELETE FROM parent_consent_requests WHERE id=$1 AND approved_at IS NULL', [reference]);
      throw error;
    }
    return result(202, { sent: true });
  }
  if (input.action !== 'authorize' || !methods.has(input.method) || !ageBands.has(input.ageBand))
    return result(400, { error: 'Invalid enrollment request.' });
  let accountKey = null;
  if (input.method === 'native' && input.ageBand !== 'under13') {
    const address = email(input.email);
    if (!address) return result(400, { error: 'Enter your account email address.' });
    accountKey = key(secret, 'account-email', address);
  }
  let parentId = null;
  if (input.ageBand === 'under13') {
    const code = typeof input.parentCode === 'string' ? input.parentCode.trim().toLowerCase() : '';
    const reference = code.split('.')[0];
    if (!codePattern.test(code) || !uuid.test(reference) ||
        !timingSafeEqual(Buffer.from(parentCode(secret, reference)), Buffer.from(code)))
      return result(403, { error: 'A valid parent approval code is required.' });
    const { rows: [approval] } = await db.query(
      `SELECT p.id,p.email_key FROM parent_consent_requests p LEFT JOIN users u ON u.id=p.user_id
       WHERE p.id=$1 AND p.approved_at IS NOT NULL AND p.notice_version=$2
       AND ((p.user_id IS NULL AND p.expires_at>NOW()) OR u.account_status='active')`,
      [reference, parentNoticeVersion],
    );
    if (!approval) return result(403, { error: 'The approval code is invalid or has expired.' });
    accountKey = approval.email_key;
    parentId = approval.id;
  }
  const ticket = randomBytes(32).toString('base64url');
  await db.query(
    'INSERT INTO age_enrollments(digest,method,age_band,email_key,parent_request_id) VALUES($1,$2,$3,$4,$5)',
    [key(secret, 'ticket', ticket), input.method, input.ageBand, accountKey, parentId],
  );
  return result(200, { ticket });
}

export async function approveParent({ db, secret, input, sendParentMail }) {
  const parent = email(input.parentEmail);
  const account = email(input.accountEmail);
  if (!parent || !account || !uuid.test(input.reference ?? '') || input.signedFormReviewed !== true ||
      input.noticeVersion !== parentNoticeVersion)
    return result(400, { error: 'Reference, parent email, account email, and signed form review are required.' });
  const accountKey = key(secret, 'account-email', account);
  const { rowCount } = await db.query(
    `UPDATE parent_consent_requests SET email_key=$3,approved_at=COALESCE(approved_at,NOW()),
       expires_at=CASE WHEN approved_at IS NULL THEN NOW()+INTERVAL '14 days' ELSE expires_at END
     WHERE id=$1 AND parent_key=$2 AND user_id IS NULL AND notice_version=$4 AND expires_at>NOW()
       AND (email_key IS NULL OR email_key=$3) RETURNING id`,
    [input.reference, key(secret, 'parent-email', parent), accountKey, parentNoticeVersion],
  );
  if (!rowCount) return result(404, { error: 'Pending consent request unavailable.' });
  await sendParentMail({ email: parent, reference: input.reference, approvalCode: parentCode(secret, input.reference) });
  return result(200, { sent: true });
}

export async function parentAccount(db, secret, input) {
  const parent = email(input.parentEmail);
  if (!parent || !uuid.test(input.reference ?? '') || input.parentVerified !== true) return null;
  const { rows: [account] } = await db.query(
    `SELECT u.cognito_sub FROM parent_consent_requests p JOIN users u ON u.id=p.user_id
     WHERE p.id=$1 AND p.parent_key=$2 AND p.approved_at IS NOT NULL AND u.age_band='under13'`,
    [input.reference, key(secret, 'parent-email', parent)],
  );
  return account?.cognito_sub ?? null;
}

export async function withdrawPendingConsent(db, secret, input) {
  const parent = email(input.parentEmail);
  if (!parent || !uuid.test(input.reference ?? '') || input.parentVerified !== true) return false;
  const { rowCount } = await db.query(
    'DELETE FROM parent_consent_requests WHERE id=$1 AND parent_key=$2 AND user_id IS NULL RETURNING id',
    [input.reference, key(secret, 'parent-email', parent)],
  );
  return rowCount > 0;
}

export async function startNativeEnrollment(db, secret, input) {
  const address = email(input.email);
  if (!address || typeof input.ticket !== 'string' || !tokenPattern.test(input.ticket)) return false;
  const { rowCount } = await db.query(
    `UPDATE age_enrollments a SET cognito_started=TRUE
     WHERE a.digest=$1 AND a.method='native' AND a.email_key=$2 AND a.expires_at>NOW() AND a.used_by IS NULL
       AND (a.age_band<>'under13' OR EXISTS(SELECT 1 FROM parent_consent_requests p
         WHERE p.id=a.parent_request_id AND p.user_id IS NULL AND p.approved_at IS NOT NULL AND p.expires_at>NOW()))
       AND (a.age_band='under13' OR NOT EXISTS(SELECT 1 FROM parent_consent_requests p
         WHERE p.email_key=a.email_key AND p.approved_at IS NOT NULL AND (p.user_id IS NOT NULL OR p.expires_at>NOW())))
     RETURNING digest`,
    [key(secret, 'ticket', input.ticket), key(secret, 'account-email', address)],
  );
  return rowCount > 0;
}

// The caller holds the account lifecycle lock and is provisioning a verified identity.
export async function enrollmentForAccount(client, secret, { ticket, accountEmail, method, user }) {
  const address = email(accountEmail);
  if (!address) throw enrollmentRequired();
  const emailKey = key(secret, 'account-email', address);
  let enrollment;
  if (typeof ticket === 'string' && tokenPattern.test(ticket)) {
    const { rows } = await client.query(
      `SELECT * FROM age_enrollments WHERE digest=$1 AND method=$2 AND expires_at>NOW()
       AND (email_key IS NULL OR email_key=$3) FOR UPDATE`, [key(secret, 'ticket', ticket), method, emailKey],
    );
    enrollment = rows[0];
  } else if (!user && method === 'native') {
    // Email verification can return on another device. Only a grant that Cognito
    // actually checked during sign-up can be recovered without the original ticket.
    const { rows } = await client.query(
      `SELECT * FROM age_enrollments WHERE email_key=$1 AND method='native'
       AND cognito_started AND expires_at>NOW() AND used_by IS NULL
       ORDER BY (age_band='under13') DESC, expires_at DESC LIMIT 1 FOR UPDATE`, [emailKey],
    );
    enrollment = rows[0];
  }
  if (!enrollment) {
    if (user && !ticket) return null;
    throw enrollmentRequired();
  }
  if (enrollment.used_by) {
    if (enrollment.used_by === user?.id) return null;
    throw enrollmentRequired();
  }
  if (user?.age_band === 'under13') {
    if (enrollment.age_band !== 'under13') throw enrollmentRequired();
    const { rows } = await client.query(
      'SELECT id FROM parent_consent_requests WHERE id=$1 AND user_id=$2 AND email_key=$3 AND notice_version=$4',
      [enrollment.parent_request_id, user.id, emailKey, parentNoticeVersion],
    );
    if (!rows.length) throw enrollmentRequired();
    await client.query('UPDATE age_enrollments SET used_by=$2 WHERE digest=$1', [enrollment.digest, user.id]);
    return null;
  }
  if (enrollment.age_band === 'under13') {
    const { rows } = await client.query(
      `SELECT id FROM parent_consent_requests WHERE id=$1 AND email_key=$2 AND approved_at IS NOT NULL
       AND notice_version=$3 AND expires_at>NOW() AND user_id IS NULL FOR UPDATE`,
      [enrollment.parent_request_id, emailKey, parentNoticeVersion],
    );
    if (!rows.length) throw enrollmentRequired();
  } else {
    const { rows } = await client.query(
      `SELECT 1 FROM parent_consent_requests WHERE email_key=$1 AND approved_at IS NOT NULL
       AND (user_id IS NOT NULL OR expires_at>NOW()) LIMIT 1`, [emailKey],
    );
    if (rows.length) throw enrollmentRequired();
  }
  if (user?.age_band && enrollment.age_band !== 'under13') {
    await client.query('UPDATE age_enrollments SET used_by=$2 WHERE digest=$1', [enrollment.digest, user.id]);
    return null;
  }
  return enrollment;
}

export async function recordEnrollment(client, userId, enrollment) {
  if (!enrollment) return;
  await client.query('UPDATE users SET age_band=$2,age_checked_at=NOW() WHERE id=$1', [userId, enrollment.age_band]);
  if (enrollment.parent_request_id) await client.query(
    'UPDATE parent_consent_requests SET user_id=$2 WHERE id=$1', [enrollment.parent_request_id, userId],
  );
  await client.query('UPDATE age_enrollments SET used_by=$2 WHERE digest=$1', [enrollment.digest, userId]);
}

export async function cleanEnrollment(db) {
  await db.query('DELETE FROM age_enrollments WHERE expires_at<=NOW()');
  await db.query('DELETE FROM parent_consent_requests WHERE user_id IS NULL AND expires_at<=NOW()');
}
