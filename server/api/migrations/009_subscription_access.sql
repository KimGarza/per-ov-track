-- No account receives paid access from signup or from a client-supplied flag.
CREATE TABLE public.subscription_access (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  active BOOLEAN NOT NULL DEFAULT FALSE,
  expires_at TIMESTAMPTZ,
  verified_until TIMESTAMPTZ NOT NULL DEFAULT '-infinity',
  is_sandbox BOOLEAN NOT NULL DEFAULT FALSE,
  product_id TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
REVOKE ALL ON public.subscription_access FROM PUBLIC;
INSERT INTO public.subscription_access(user_id) SELECT id FROM public.users;
CREATE FUNCTION public.initialize_subscription_access() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  INSERT INTO public.subscription_access(user_id) VALUES(NEW.id) ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER initialize_subscription_access AFTER INSERT ON public.users
FOR EACH ROW EXECUTE FUNCTION public.initialize_subscription_access();
REVOKE ALL ON FUNCTION public.initialize_subscription_access() FROM PUBLIC;

-- Health-data requests deliberately drop the migration/owner role.
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='crimson_paid_data') THEN
    CREATE ROLE crimson_paid_data NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END $$;
GRANT crimson_paid_data TO CURRENT_USER;
GRANT USAGE ON SCHEMA public TO crimson_paid_data;
GRANT SELECT(id,cognito_sub) ON public.users TO crimson_paid_data;
CREATE FUNCTION public.has_subscription_access(account_id UUID) RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.subscription_access a JOIN public.users u ON u.id=a.user_id
    WHERE a.user_id=account_id AND u.cognito_sub=current_setting('app.cognito_sub',true)
      AND a.active AND a.expires_at>statement_timestamp() AND a.verified_until>statement_timestamp()
      AND (NOT a.is_sandbox OR current_setting('app.billing_environment',true) IN ('dev','stage'))
  )
$$;
REVOKE ALL ON FUNCTION public.has_subscription_access(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.has_subscription_access(UUID) TO crimson_paid_data;
DO $$ DECLARE name TEXT; BEGIN
  FOREACH name IN ARRAY ARRAY['cycle_profiles','cycle_day_entries','cycle_sync_accounts','cycle_sync_mutations'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',name);
    EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON public.%I TO crimson_paid_data',name);
    EXECUTE format('CREATE POLICY paid_owner_access ON public.%I FOR ALL TO crimson_paid_data USING (public.has_subscription_access(user_id)) WITH CHECK (public.has_subscription_access(user_id))',name);
  END LOOP;
END $$;
