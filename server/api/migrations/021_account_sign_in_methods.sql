-- Sign-in methods are distinct from Cognito subjects used to route sessions.
CREATE TABLE public.account_sign_in_methods (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  provider TEXT NOT NULL CHECK (provider IN ('native', 'google', 'apple')),
  provider_subject TEXT NOT NULL CHECK (btrim(provider_subject) <> ''),
  PRIMARY KEY (user_id, provider),
  UNIQUE (provider, provider_subject)
);

INSERT INTO public.account_sign_in_methods(user_id, provider, provider_subject)
SELECT user_id, provider, provider_subject FROM public.user_identities
WHERE provider IN ('google', 'apple');

-- Only use known local Cognito usernames for the native backfill. An external
-- username may have since gained a password, which is checked at account sync.
INSERT INTO public.account_sign_in_methods(user_id, provider, provider_subject)
SELECT i.user_id, 'native', i.provider_subject FROM public.user_identities i
JOIN public.users u ON u.id=i.user_id AND u.cognito_sub=i.provider_subject
WHERE i.provider='cognito' AND i.cognito_username IS NOT NULL
  AND i.cognito_username !~* '^(google|signinwithapple)_';

REVOKE ALL ON public.account_sign_in_methods FROM PUBLIC;
GRANT SELECT, INSERT ON public.account_sign_in_methods TO crimson_api_runtime;
