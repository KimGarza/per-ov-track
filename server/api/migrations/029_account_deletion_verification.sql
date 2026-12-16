CREATE TABLE public.account_deletion_verification (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  session_binding TEXT NOT NULL,
  challenge_digest TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  verified BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ NOT NULL
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.account_deletion_verification TO crimson_api_runtime;
