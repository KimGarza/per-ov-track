ALTER TABLE sync_resets ADD COLUMN mode TEXT NOT NULL DEFAULT 'all'
  CHECK (mode IN ('all', 'cycle'));
