CREATE TABLE public.dev_subscription_previews (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  session_family TEXT NOT NULL,
  plan TEXT NOT NULL CHECK (plan IN ('monthly', 'annual')),
  expires_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (user_id, session_family)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.dev_subscription_previews TO crimson_api_runtime;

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
  ) OR (current_database()='crimrhyth_dev' AND current_setting('app.billing_environment',true)='dev' AND EXISTS (
    SELECT 1 FROM public.dev_subscription_previews p JOIN public.users u ON u.id=p.user_id
    WHERE p.user_id=account_id AND u.cognito_sub=current_setting('app.cognito_sub',true)
      AND u.account_status='active' AND u.email_verified
      AND p.session_family=current_setting('app.dev_preview_session',true) AND p.expires_at>statement_timestamp()
      AND NOT EXISTS (
        SELECT 1 FROM public.auth_session_revocations r WHERE r.token_family=p.session_family AND r.expires_at>statement_timestamp()
      )
  ))
$$;
