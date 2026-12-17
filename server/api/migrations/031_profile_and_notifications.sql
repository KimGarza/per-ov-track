ALTER TABLE public.users ADD COLUMN preferred_name TEXT CHECK (char_length(preferred_name)<=80);
ALTER TABLE public.users ADD COLUMN name_prompt_pending BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.users ALTER COLUMN name_prompt_pending SET DEFAULT true;
ALTER TABLE public.support_messages ADD COLUMN reply_name TEXT CHECK (char_length(reply_name)<=80);
ALTER TABLE public.subscription_access ADD COLUMN billing_store TEXT;

CREATE TABLE public.account_signup_flags (
  email_key TEXT PRIMARY KEY,
  flagged_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  cleared_at TIMESTAMPTZ
);
GRANT SELECT, INSERT ON public.account_signup_flags TO crimson_api_runtime;
GRANT UPDATE (flagged_at, cleared_at) ON public.account_signup_flags TO crimson_api_runtime;

CREATE TABLE public.account_notifications (
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('welcome','support','subscription')),
  reference TEXT NOT NULL DEFAULT '',
  name TEXT,
  store TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  sent_at TIMESTAMPTZ,
  PRIMARY KEY (user_id,kind,reference)
);
-- Existing paid subscribers should not receive a welcome email retroactively.
INSERT INTO public.account_notifications(user_id,kind,sent_at)
SELECT user_id,'subscription',NOW() FROM public.subscription_access
WHERE access_kind='subscription' AND NOT is_sandbox;

CREATE INDEX account_notifications_pending ON public.account_notifications(retry_at) WHERE sent_at IS NULL;
GRANT SELECT, INSERT, UPDATE ON public.account_notifications TO crimson_api_runtime;

CREATE FUNCTION public.queue_support_acknowledgment() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  INSERT INTO public.account_notifications(user_id,kind,reference,name)
  SELECT id,'support',NEW.id::text,NEW.reply_name FROM public.users WHERE cognito_sub=NEW.cognito_sub
  ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER queue_support_acknowledgment AFTER INSERT ON public.support_messages
FOR EACH ROW EXECUTE FUNCTION public.queue_support_acknowledgment();

CREATE FUNCTION public.queue_subscription_thank_you() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.active AND NOT NEW.is_sandbox AND NEW.access_kind='subscription' AND NEW.billing_store IN ('app_store','play_store') THEN
    INSERT INTO public.account_notifications(user_id,kind,store) VALUES(NEW.user_id,'subscription',NEW.billing_store)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER queue_subscription_thank_you AFTER INSERT OR UPDATE ON public.subscription_access
FOR EACH ROW EXECUTE FUNCTION public.queue_subscription_thank_you();
