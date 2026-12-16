-- Remove any remaining age enrollment schema from an environment that ran 025.
-- The tables are optional because clean environments no longer run that migration.
DROP TABLE IF EXISTS public.age_enrollments;
DROP TABLE IF EXISTS public.parent_consent_requests;

ALTER TABLE public.users
  DROP COLUMN IF EXISTS age_band,
  DROP COLUMN IF EXISTS age_checked_at;
