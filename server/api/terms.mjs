import prelaunch from './terms-prelaunch.json' with { type: 'json' };

let migrated = false;
async function termsSchema(db) {
  if (!migrated) {
    const { rows: [schema] } = await db.query("SELECT to_regclass('public.terms_publication') IS NOT NULL AS ready");
    migrated = schema?.ready === true;
  }
  return migrated;
}

export async function currentTerms(db) {
  if (!await termsSchema(db)) return prelaunch;
  const { rows: [document] } = await db.query(
    `SELECT p.version,d.effective_date AS "effectiveDate",d.sections
     FROM terms_publication p JOIN terms_documents d USING(version) WHERE p.singleton`,
  );
  if (!document) throw new Error('Current terms are not configured');
  if (document.version === prelaunch.version && document.sections === null) return prelaunch;
  if (!Array.isArray(document.sections) || !document.sections.length ||
      !document.sections.every(section => Array.isArray(section) && section.length === 2 &&
        section.every(value => typeof value === 'string' && value.trim())))
    throw new Error('Current terms document is incomplete');
  return document;
}

export async function termsStatus(db, subject) {
  if (!await termsSchema(db)) {
    const { rows: [user] } = await db.query('SELECT terms_version FROM users WHERE cognito_sub=$1', [subject]);
    return { termsAccepted: user?.terms_version === prelaunch.version, termsUpdateRequired: false };
  }
  const { rows } = await db.query(
    `SELECT u.terms_version AS accepted_version,p.version AS current_version
     FROM users u CROSS JOIN terms_publication p WHERE u.cognito_sub=$1 AND p.singleton`,
    [subject],
  );
  const terms = rows[0];
  return {
    termsAccepted: !!terms && terms.accepted_version === terms.current_version,
    termsUpdateRequired: !!terms?.accepted_version && terms.accepted_version !== terms.current_version,
  };
}

export async function acceptTermsVersion(db, subject, version) {
  if (!await termsSchema(db)) {
    if (version !== prelaunch.version) return false;
    const result = await db.query(
      "UPDATE users SET terms_version=$2,terms_accepted_at=COALESCE(terms_accepted_at,NOW()) WHERE cognito_sub=$1 AND account_status='active'",
      [subject, version],
    );
    return result.rowCount > 0;
  }
  // Lock the publication row while writing so a simultaneous publication
  // cannot record consent to a newer document that the person did not see.
  const { rows } = await db.query(
    `WITH publication AS (
       SELECT version FROM terms_publication WHERE singleton AND version=$2 FOR SHARE
     ), accepted AS (
       UPDATE users u SET terms_version=p.version,
         terms_accepted_at=CASE WHEN u.terms_version=p.version THEN COALESCE(u.terms_accepted_at,NOW()) ELSE NOW() END
       FROM publication p WHERE u.cognito_sub=$1 AND u.account_status='active'
       RETURNING u.id, u.terms_version, u.terms_accepted_at
     ), history AS (
       INSERT INTO terms_acceptances(user_id,version,accepted_at)
       SELECT id,terms_version,terms_accepted_at FROM accepted ON CONFLICT DO NOTHING
     ) SELECT id FROM accepted`,
    [subject, version],
  );
  return rows.length > 0;
}
