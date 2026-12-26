ALTER TABLE public.auth_password_resets
  ADD COLUMN completion_started_at timestamptz;
