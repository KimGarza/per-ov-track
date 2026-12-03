ALTER TABLE account_deletions ADD COLUMN retry_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
DROP INDEX account_deletions_pending_idx;
CREATE INDEX account_deletions_pending_idx ON account_deletions(retry_at,requested_at,cognito_sub)
  WHERE completed_at IS NULL;
