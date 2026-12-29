ALTER TABLE support_messages ADD COLUMN admin_status text NOT NULL DEFAULT 'open'
  CHECK (admin_status IN ('open', 'active', 'closed'));

CREATE TABLE support_admin_activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_subject text NOT NULL,
  target_subject text NOT NULL,
  action text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE support_refund_restriction_overrides (
  email_key text PRIMARY KEY,
  cleared_at timestamptz NOT NULL DEFAULT now()
);
