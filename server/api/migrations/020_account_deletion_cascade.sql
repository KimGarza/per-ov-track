-- Persist the canonical subject on each identity tombstone so a retry can finish
-- the whole account after one of its Cognito identities has already been removed.
ALTER TABLE public.account_deletions ADD COLUMN account_sub TEXT, ADD COLUMN cognito_username TEXT;
CREATE INDEX account_deletions_account_sub_idx ON public.account_deletions(account_sub)
  WHERE account_sub IS NOT NULL;

GRANT DELETE ON public.api_smoke_tests TO crimson_api_runtime;
