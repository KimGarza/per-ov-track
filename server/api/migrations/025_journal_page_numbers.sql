ALTER TABLE sync_accounts ADD COLUMN journal_next_page BIGINT CHECK (journal_next_page > 0);
