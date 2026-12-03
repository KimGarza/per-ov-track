ALTER TABLE account_deletions ADD COLUMN completed_at TIMESTAMPTZ;
CREATE INDEX account_deletions_pending_idx ON account_deletions(requested_at)
  WHERE completed_at IS NULL;
CREATE INDEX account_deletions_completed_idx ON account_deletions(completed_at)
  WHERE completed_at IS NOT NULL;
