ALTER TABLE public.user_identities DROP CONSTRAINT user_identities_user_id_provider_key;
CREATE UNIQUE INDEX user_identities_one_per_social_provider
  ON public.user_identities(user_id,provider) WHERE provider <> 'cognito';
ALTER TABLE public.user_identities ADD COLUMN cognito_username TEXT;
CREATE INDEX user_identities_cognito_account_idx
  ON public.user_identities(user_id) WHERE provider='cognito';

-- Reserve a verified email for one app account. Existing duplicates require
-- explicit review and remain untouched by this migration.
CREATE TABLE public.account_email_owners (
  email TEXT PRIMARY KEY,
  user_id UUID UNIQUE NOT NULL REFERENCES public.users(id) ON DELETE CASCADE
);
INSERT INTO public.account_email_owners(email,user_id)
SELECT lower(btrim(email)), min(id::text)::uuid FROM public.users
WHERE email_verified AND email IS NOT NULL AND btrim(email)<>''
GROUP BY lower(btrim(email)) HAVING count(*)=1;
CREATE INDEX users_verified_email_lookup_idx ON public.users(lower(btrim(email)))
  WHERE email_verified AND email IS NOT NULL;

CREATE TABLE public.deleted_accounts (
  account_sub TEXT PRIMARY KEY,
  email_key TEXT NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX deleted_accounts_email_idx ON public.deleted_accounts(email_key);
CREATE TABLE public.account_recreations (
  account_sub TEXT PRIMARY KEY,
  email_key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX account_recreations_email_date_idx ON public.account_recreations(email_key,created_at);
CREATE TABLE public.flagged_accounts (
  email_key TEXT PRIMARY KEY,
  recreations_30_days INTEGER NOT NULL,
  recreations_365_days INTEGER NOT NULL,
  flagged_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.account_deletions ADD COLUMN email_key TEXT;
REVOKE ALL ON public.account_email_owners, public.deleted_accounts,
  public.account_recreations, public.flagged_accounts FROM PUBLIC;
GRANT SELECT, INSERT ON public.account_email_owners, public.deleted_accounts,
  public.account_recreations TO crimson_api_runtime;
GRANT SELECT, INSERT, UPDATE ON public.flagged_accounts TO crimson_api_runtime;

ALTER TABLE public.auth_password_resets ADD COLUMN purpose TEXT NOT NULL DEFAULT 'reset'
  CHECK (purpose IN ('reset','signup'));
