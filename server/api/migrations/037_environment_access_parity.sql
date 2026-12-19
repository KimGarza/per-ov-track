-- Revoke the obsolete automatic browser entitlement everywhere. The
-- authenticated, session-scoped preview remains a separate intentional tool.
UPDATE public.subscription_access
SET active=false, expires_at=NULL, verified_until=statement_timestamp(),
    is_sandbox=false, product_id=NULL, billing_store=NULL, access_kind='none'
WHERE access_kind='development' OR product_id='development_browser';

ALTER TABLE public.subscription_access DROP CONSTRAINT subscription_access_access_kind_check;
ALTER TABLE public.subscription_access ADD CONSTRAINT subscription_access_access_kind_check
  CHECK(access_kind IN ('subscription','free','none'));

CREATE OR REPLACE FUNCTION public.has_subscription_access(account_id UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.subscription_access a JOIN public.users u ON u.id=a.user_id
    WHERE a.user_id=account_id AND u.cognito_sub=current_setting('app.cognito_sub',true)
      AND u.account_status='active'
      AND a.active AND a.expires_at>statement_timestamp() AND a.verified_until>statement_timestamp()
      AND (NOT a.is_sandbox OR current_setting('app.billing_environment',true) IN ('dev','stage'))
      AND a.access_kind IN ('subscription','free')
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

-- Retain archived exercise versions and acceptance history; all environments
-- now publish the same canonical Terms.
UPDATE public.terms_publication SET version='2026-12-17'
WHERE singleton AND version IN ('2026-12-16-dev-1','2026-12-18-dev-1','2026-12-18-dev-2');

-- Verified sandbox purchases in either isolated testing environment follow
-- the same notification queue logic. Delivery remains restricted to the
-- configured test inbox; no real customer emails are sent from test systems.
CREATE OR REPLACE FUNCTION public.queue_subscription_thank_you() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.active AND NEW.access_kind='subscription' AND NEW.billing_store IN ('app_store','play_store')
    AND (NOT NEW.is_sandbox OR current_database() IN ('crimrhyth_dev','crimrhyth_stage')) THEN
    INSERT INTO public.account_notifications(user_id,kind,store) VALUES(NEW.user_id,'subscription',NEW.billing_store)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;

-- The deliberate "delete all dev users" command is a clean test reset, unlike
-- ordinary account deletion. Never clear a real account's retained window.
CREATE FUNCTION public.finish_dev_account_reset() RETURNS BOOLEAN
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public AS $$
BEGIN
  IF current_database() <> 'crimrhyth_dev' THEN
    RETURN false;
  END IF;
  LOCK TABLE public.users IN SHARE ROW EXCLUSIVE MODE;
  IF EXISTS (SELECT 1 FROM public.users) THEN
    RETURN false;
  END IF;
  DELETE FROM public.account_signup_flags;
  DELETE FROM public.account_lifecycle_history;
  DELETE FROM public.free_access_windows;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION public.finish_dev_account_reset() FROM PUBLIC;
DO $$ BEGIN
  IF current_database()='crimrhyth_dev' THEN
    GRANT EXECUTE ON FUNCTION public.finish_dev_account_reset() TO crimson_api_runtime;
  END IF;
END $$;
