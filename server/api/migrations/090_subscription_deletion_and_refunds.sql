-- Separate billing cleanup from personal-data deletion. No cycle data, email,
-- or authentication credentials are retained in this queue.
CREATE TABLE billing_deletion_jobs (
  billing_id TEXT PRIMARY KEY,
  requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX billing_deletion_jobs_retry_idx ON billing_deletion_jobs(retry_at,requested_at);
CREATE TABLE billing_refund_history (
  email_key TEXT NOT NULL,
  transaction_key TEXT PRIMARY KEY,
  refunded_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX billing_refund_history_lookup ON billing_refund_history(email_key,refunded_at);
-- Three verified refunds in 365 days permanently end the discretionary in-app
-- refund policy for the same keyed identity, never the customer's store rights.
CREATE TABLE billing_refund_limits (
  email_key TEXT PRIMARY KEY,
  limited_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
REVOKE ALL ON billing_deletion_jobs,billing_refund_history,billing_refund_limits FROM PUBLIC;
