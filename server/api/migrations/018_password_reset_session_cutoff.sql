CREATE TABLE auth_password_reset_cutoffs (
  cognito_sub TEXT PRIMARY KEY,
  reset_at TIMESTAMPTZ NOT NULL
);
REVOKE ALL ON auth_password_reset_cutoffs FROM PUBLIC;
