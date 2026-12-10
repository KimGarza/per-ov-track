-- Invoked manually by the dev reset workflow through the database migrator.
-- The manual filename keeps it out of automatic numbered migrations.
BEGIN;

DO $reset$
BEGIN
  IF current_database() <> 'crimrhyth_dev' THEN
    RAISE EXCEPTION 'User reset requires crimrhyth_dev';
  END IF;

  -- Serialize with normal migrations and record successful execution once.
  PERFORM pg_advisory_xact_lock(76421083);
  INSERT INTO public.schema_migrations (filename, checksum)
  VALUES ('manual_reset_current_dev_users.sql', 'manual')
  ON CONFLICT (filename) DO NOTHING;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'The one-time dev user reset has already run';
  END IF;

  -- Prevent account creation during the reset and use the existing foreign keys.
  LOCK TABLE public.users IN ACCESS EXCLUSIVE MODE;

  -- These tables contain user data but do not reference users with a foreign key.
  DELETE FROM public.support_messages;
  DELETE FROM public.auth_password_resets;
  DELETE FROM public.auth_password_reset_cutoffs;
  DELETE FROM public.users;

  -- Preserve lifecycle tombstones, session revocations, free-access history,
  -- recovery rate limits, and service records.
END
$reset$;

COMMIT;
