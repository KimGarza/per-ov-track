-- Resolve legacy reset attempts whose outcome was never recorded.
UPDATE public.auth_password_reset_cutoffs
SET reset_at=clock_timestamp()+INTERVAL '1 minute'
WHERE reset_at='infinity';

-- One event of each kind per app account. No foreign key to the deleted
-- user row and no plaintext email. Reuse the existing HMAC email identity.
CREATE TABLE public.account_lifecycle_history (
  account_id UUID NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('created','deleted')),
  email_key TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (account_id,event)
);
CREATE INDEX account_lifecycle_email_events_idx
  ON public.account_lifecycle_history(email_key,event,occurred_at);
REVOKE ALL ON public.account_lifecycle_history FROM PUBLIC;
GRANT SELECT, INSERT ON public.account_lifecycle_history TO crimson_api_runtime;

CREATE FUNCTION public.record_account_creation() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  INSERT INTO public.account_lifecycle_history(account_id,event,email_key,occurred_at)
  SELECT id,'created',NEW.email_key,created_at FROM public.users WHERE id=NEW.user_id
  ON CONFLICT (account_id,event) DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER record_account_creation
AFTER INSERT ON public.user_free_access
FOR EACH ROW EXECUTE FUNCTION public.record_account_creation();

INSERT INTO public.account_lifecycle_history(account_id,event,email_key,occurred_at)
SELECT u.id,'created',f.email_key,u.created_at
FROM public.users u JOIN public.user_free_access f ON f.user_id=u.id
ON CONFLICT (account_id,event) DO NOTHING;

CREATE FUNCTION public.record_account_deletion() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  INSERT INTO public.account_lifecycle_history(account_id,event,email_key,occurred_at)
  SELECT OLD.id,'deleted',email_key,clock_timestamp() FROM public.account_lifecycle_history
  WHERE account_id=OLD.id AND event='created'
  ON CONFLICT (account_id,event) DO NOTHING;
  RETURN OLD;
END $$;
CREATE TRIGGER record_account_deletion
BEFORE DELETE ON public.users
FOR EACH ROW EXECUTE FUNCTION public.record_account_deletion();
