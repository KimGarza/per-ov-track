CREATE OR REPLACE FUNCTION public.queue_subscription_thank_you() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path=pg_catalog,public AS $$
BEGIN
  IF NEW.active AND NEW.access_kind='subscription' AND NEW.billing_store IN ('app_store','play_store')
    AND (NOT NEW.is_sandbox OR current_database()='crimrhyth_dev') THEN
    INSERT INTO public.account_notifications(user_id,kind,store) VALUES(NEW.user_id,'subscription',NEW.billing_store)
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
