CREATE TABLE terms_documents (
  version TEXT PRIMARY KEY,
  effective_date TEXT NOT NULL,
  sections JSONB,
  CHECK (sections IS NULL OR jsonb_typeof(sections) = 'array')
);
INSERT INTO terms_documents(version,effective_date) VALUES ('2026-12-02','December 15, 2026');

CREATE TABLE terms_publication (
  singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (singleton),
  version TEXT NOT NULL REFERENCES terms_documents(version)
);
INSERT INTO terms_publication(version) VALUES ('2026-12-02');

CREATE TABLE terms_acceptances (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version TEXT NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, version)
);
INSERT INTO terms_acceptances(user_id,version,accepted_at)
SELECT id,terms_version,terms_accepted_at FROM users
WHERE terms_version IS NOT NULL AND terms_accepted_at IS NOT NULL;

GRANT SELECT ON terms_documents, terms_publication TO crimson_api_runtime;
GRANT SELECT, INSERT ON terms_acceptances TO crimson_api_runtime;
