ALTER TABLE sync_resets DROP CONSTRAINT IF EXISTS sync_resets_mode_check;
ALTER TABLE sync_resets ADD CONSTRAINT sync_resets_mode_check CHECK (mode IN ('all', 'cycle', 'tracking'));
