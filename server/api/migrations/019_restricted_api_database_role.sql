DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='crimson_api_runtime') THEN
    CREATE ROLE crimson_api_runtime NOLOGIN NOINHERIT;
  END IF;
END $$;

-- Older PostgreSQL releases may grant schema creation to PUBLIC by default.
GRANT CREATE ON SCHEMA public TO CURRENT_USER;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO crimson_api_runtime;
GRANT crimson_paid_data TO crimson_api_runtime;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.users, public.support_messages TO crimson_api_runtime;
GRANT SELECT, INSERT, UPDATE ON public.user_identities, public.user_free_access,
  public.subscription_access, public.account_deletions TO crimson_api_runtime;
GRANT SELECT, INSERT ON public.free_access_windows TO crimson_api_runtime;
GRANT SELECT, INSERT, DELETE ON public.auth_session_revocations TO crimson_api_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.auth_password_resets, public.auth_recovery_limits,
  public.auth_password_reset_cutoffs TO crimson_api_runtime;
GRANT USAGE ON SEQUENCE public.subscription_verification_order TO crimson_api_runtime;

-- Account export and maintenance intentionally run outside the paid-data role.
-- DML grants below limit that access; paid requests still SET LOCAL ROLE.
GRANT SELECT ON public.cycle_profiles, public.cycle_day_entries, public.sync_documents TO crimson_api_runtime;
GRANT SELECT, INSERT, UPDATE ON public.user_preferences TO crimson_api_runtime;
GRANT SELECT, UPDATE ON public.sync_accounts TO crimson_api_runtime;
GRANT SELECT, DELETE ON public.sync_changes, public.sync_receipts, public.sync_recovery TO crimson_api_runtime;
DO $$ DECLARE table_name TEXT; BEGIN
  FOREACH table_name IN ARRAY ARRAY['cycle_profiles','cycle_day_entries','sync_documents',
    'user_preferences','sync_accounts','sync_changes','sync_receipts','sync_recovery'] LOOP
    EXECUTE format('CREATE POLICY api_runtime_access ON public.%I TO crimson_api_runtime USING (true) WITH CHECK (true)',table_name);
  END LOOP;
END $$;

CREATE TABLE IF NOT EXISTS public.api_smoke_tests (
  id UUID PRIMARY KEY,
  user_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
GRANT SELECT, INSERT ON public.api_smoke_tests TO crimson_api_runtime;
