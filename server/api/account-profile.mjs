export async function savePreferredName(db, subject, input) {
  if (typeof input?.name !== 'string' ||
      input.name.length > 80 || /[\u0000-\u001f\u007f]/u.test(input.name)) {
    return { status: 400, body: { error: 'Enter a name up to 80 characters, or skip.' } };
  }
  const { rows: [profile] } = await db.query(`
    WITH previous AS (
      SELECT id,name_prompt_pending FROM users
      WHERE cognito_sub=$1 AND account_status='active' FOR UPDATE
    ), saved AS (
      UPDATE users u SET preferred_name=$2,name_prompt_pending=false,updated_at=NOW()
      FROM previous p WHERE u.id=p.id
      RETURNING u.id,u.preferred_name,p.name_prompt_pending AS was_pending
    ), welcome AS (
      INSERT INTO account_notifications(user_id,kind,name)
      SELECT id,'welcome',preferred_name FROM saved WHERE was_pending
      ON CONFLICT DO NOTHING
    ) SELECT preferred_name FROM saved`, [subject, input.name.trim() || null]);
  return profile
    ? { status: 200, body: { preferredName: profile.preferred_name } }
    : { status: 404, body: { error: 'Account unavailable' } };
}
