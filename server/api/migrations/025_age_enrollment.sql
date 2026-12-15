ALTER TABLE users ADD COLUMN age_band TEXT CHECK (age_band IN ('under13', '13to17', '18plus'));
ALTER TABLE users ADD COLUMN age_checked_at TIMESTAMPTZ;

CREATE TABLE parent_consent_requests (
  id UUID PRIMARY KEY,
  parent_key TEXT NOT NULL,
  email_key TEXT,
  notice_version TEXT NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '14 days',
  approved_at TIMESTAMPTZ,
  user_id UUID UNIQUE REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX parent_consent_pending_expiry ON parent_consent_requests(expires_at) WHERE user_id IS NULL;
CREATE INDEX parent_consent_account_email ON parent_consent_requests(email_key) WHERE email_key IS NOT NULL;

CREATE TABLE age_enrollments (
  digest TEXT PRIMARY KEY,
  method TEXT NOT NULL CHECK (method IN ('native', 'federated')),
  age_band TEXT NOT NULL CHECK (age_band IN ('under13', '13to17', '18plus')),
  email_key TEXT,
  parent_request_id UUID REFERENCES parent_consent_requests(id) ON DELETE CASCADE,
  used_by UUID REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW() + INTERVAL '24 hours',
  cognito_started BOOLEAN NOT NULL DEFAULT FALSE
);
CREATE INDEX age_enrollments_native_email ON age_enrollments(email_key) WHERE method = 'native';
CREATE INDEX age_enrollments_expiry ON age_enrollments(expires_at);
GRANT SELECT, INSERT, UPDATE, DELETE ON parent_consent_requests, age_enrollments TO crimson_api_runtime;
