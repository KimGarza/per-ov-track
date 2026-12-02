-- Credentials and verification codes remain exclusively in Cognito.
ALTER TABLE users ADD COLUMN email_verified BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE users ADD COLUMN account_status TEXT NOT NULL DEFAULT 'active' CHECK (account_status IN ('active','disabled'));
ALTER TABLE users ADD COLUMN billing_id TEXT;
UPDATE users SET billing_id=cognito_sub;
ALTER TABLE users ALTER COLUMN billing_id SET NOT NULL;
ALTER TABLE users ALTER COLUMN billing_id SET DEFAULT gen_random_uuid()::text;
CREATE UNIQUE INDEX users_billing_id_unique ON users(billing_id);
ALTER TABLE users ADD COLUMN plan_prompt_seen BOOLEAN NOT NULL DEFAULT FALSE;
CREATE TABLE user_identities (
  provider TEXT NOT NULL CHECK(provider IN ('cognito','google','apple')),
  provider_subject TEXT NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(provider,provider_subject),
  UNIQUE(user_id,provider)
);
INSERT INTO user_identities(provider,provider_subject,user_id) SELECT 'cognito',cognito_sub,id FROM users;
-- Retained on account deletion: no email, user id, or cycle data in this table.
CREATE TABLE free_access_windows (
  email_key TEXT PRIMARY KEY,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL DEFAULT NOW()+INTERVAL '72 hours',
  CHECK(expires_at=started_at+INTERVAL '72 hours')
);
CREATE TABLE user_free_access (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  email_key TEXT NOT NULL REFERENCES free_access_windows(email_key)
);
REVOKE ALL ON user_identities,free_access_windows,user_free_access FROM PUBLIC;
ALTER TABLE subscription_access ADD COLUMN access_kind TEXT NOT NULL DEFAULT 'subscription' CHECK(access_kind IN ('subscription','free','development','none'));
-- Defense in depth: free access must match the retained server deadline as well as the short verification lease.
CREATE OR REPLACE FUNCTION public.has_subscription_access(account_id UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.subscription_access a JOIN public.users u ON u.id=a.user_id
    WHERE a.user_id=account_id AND u.cognito_sub=current_setting('app.cognito_sub',true)
      AND u.account_status='active'
      AND a.active AND a.expires_at>statement_timestamp() AND a.verified_until>statement_timestamp()
      AND (NOT a.is_sandbox OR current_setting('app.billing_environment',true) IN ('dev','stage'))
      AND (a.access_kind<>'development' OR current_setting('app.billing_environment',true)='dev')
      AND (a.access_kind<>'free' OR EXISTS (
        SELECT 1 FROM public.user_free_access f JOIN public.free_access_windows w ON w.email_key=f.email_key
        WHERE f.user_id=u.id AND w.expires_at>statement_timestamp() AND a.expires_at<=w.expires_at
      ))
  )
$$;

CREATE TABLE auth_session_revocations (
  token_family TEXT PRIMARY KEY,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
REVOKE ALL ON auth_session_revocations FROM PUBLIC;
