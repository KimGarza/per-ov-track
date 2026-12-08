CREATE TABLE auth_password_resets (
  email_key TEXT PRIMARY KEY,
  username TEXT,
  subject TEXT,
  code_digest TEXT,
  grant_digest TEXT UNIQUE,
  attempts SMALLINT NOT NULL DEFAULT 0,
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE auth_recovery_limits (
  key TEXT PRIMARY KEY,
  hits INTEGER NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL
);
