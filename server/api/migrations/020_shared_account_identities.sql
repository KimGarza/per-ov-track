-- Earlier deployments may have installed these columns and indexes.
-- Persist the canonical subject on each identity tombstone so a retry can finish
-- the whole account after one of its Cognito identities has already been removed.
ALTER TABLE public.account_deletions ADD COLUMN IF NOT EXISTS account_sub TEXT, ADD COLUMN IF NOT EXISTS cognito_username TEXT;
CREATE INDEX IF NOT EXISTS account_deletions_account_sub_idx ON public.account_deletions(account_sub)
  WHERE account_sub IS NOT NULL;

GRANT DELETE ON public.api_smoke_tests TO crimson_api_runtime;

-- Refuse to migrate if existing normalized emails collide.
CREATE UNIQUE INDEX users_normalized_email_unique
  ON public.users (lower(btrim(email))) WHERE email IS NOT NULL;

ALTER TABLE public.user_identities DROP CONSTRAINT IF EXISTS user_identities_user_id_provider_key;
CREATE UNIQUE INDEX IF NOT EXISTS user_identities_one_per_social_provider
  ON public.user_identities(user_id,provider) WHERE provider <> 'cognito';
ALTER TABLE public.user_identities ADD COLUMN IF NOT EXISTS cognito_username TEXT;
CREATE INDEX IF NOT EXISTS user_identities_cognito_account_idx
  ON public.user_identities(user_id) WHERE provider='cognito';

ALTER TABLE public.auth_password_resets ADD COLUMN IF NOT EXISTS purpose TEXT NOT NULL DEFAULT 'reset'
  CHECK (purpose IN ('reset','signup'));
