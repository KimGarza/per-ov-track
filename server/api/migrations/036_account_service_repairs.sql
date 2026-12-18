CREATE INDEX support_messages_account_created_at ON public.support_messages(cognito_sub, created_at);
ALTER TABLE public.dev_subscription_previews ADD COLUMN canceled_at TIMESTAMPTZ;
ALTER TABLE public.free_access_windows ADD COLUMN paid_started_at TIMESTAMPTZ;
GRANT UPDATE (paid_started_at) ON public.free_access_windows TO crimson_api_runtime;

UPDATE public.free_access_windows w SET paid_started_at=a.updated_at
FROM public.user_free_access f JOIN public.subscription_access a ON a.user_id=f.user_id
WHERE f.email_key=w.email_key AND a.access_kind='subscription' AND NOT a.is_sandbox
  AND a.product_id IS NOT NULL AND a.expires_at IS NOT NULL;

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
        WHERE f.user_id=u.id AND w.paid_started_at IS NULL AND w.expires_at>statement_timestamp() AND a.expires_at<=w.expires_at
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


-- Advance only the dev exercise, leaving each accepted version intact.
INSERT INTO public.terms_documents(version, effective_date, sections)
SELECT '2026-12-18-dev-2', 'December 18, 2026',
       jsonb_set(sections, '{1,1}', to_jsonb(replace(sections #>> '{1,1}',
         'tell us if you think someone else has accessed your account.',
         'contact support if you think someone else has accessed your account.')))
FROM public.terms_documents
WHERE version='2026-12-18-dev-1' AND current_database()='crimrhyth_dev';

UPDATE public.terms_publication SET version='2026-12-18-dev-2'
WHERE singleton AND version='2026-12-18-dev-1' AND current_database()='crimrhyth_dev';
