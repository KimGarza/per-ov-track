-- Shared account-scoped protocol. Change payloads are scrubbed on explicit resets.
CREATE TABLE sync_accounts(user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, revision BIGINT NOT NULL DEFAULT 0, generation INTEGER NOT NULL DEFAULT 0);
CREATE TABLE sync_documents(user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, key TEXT NOT NULL, value JSONB, revision BIGINT NOT NULL, PRIMARY KEY(user_id,key));
CREATE TABLE sync_changes(user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, revision BIGINT NOT NULL, key TEXT NOT NULL, value JSONB, generation INTEGER NOT NULL, PRIMARY KEY(user_id,revision));
CREATE TABLE sync_receipts(user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, operation_id TEXT NOT NULL, fingerprint TEXT NOT NULL, result JSONB NOT NULL, PRIMARY KEY(user_id,operation_id));
CREATE TABLE sync_resets(user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE, generation INTEGER NOT NULL, from_date TEXT, through_date TEXT, PRIMARY KEY(user_id,generation));
ALTER TABLE support_messages ADD COLUMN operation_id TEXT;
CREATE UNIQUE INDEX support_operation_unique ON support_messages(cognito_sub,operation_id);
ALTER TABLE support_messages ADD COLUMN attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE support_messages ADD COLUMN retry_after TIMESTAMPTZ NOT NULL DEFAULT NOW();
DO $$ DECLARE name TEXT; BEGIN
 FOREACH name IN ARRAY ARRAY['sync_accounts','sync_documents','sync_changes','sync_receipts','sync_resets'] LOOP
  EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY',name);
  EXECUTE format('REVOKE ALL ON %I FROM PUBLIC',name);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON %I TO crimson_paid_data',name);
  EXECUTE format('CREATE POLICY paid_owner_access ON %I FOR ALL TO crimson_paid_data USING (public.has_subscription_access(user_id)) WITH CHECK (public.has_subscription_access(user_id))',name);
 END LOOP;
END $$;
GRANT SELECT(avatar) ON users TO crimson_paid_data;
ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;
GRANT SELECT ON user_preferences TO crimson_paid_data;
CREATE POLICY paid_preferences_read ON user_preferences FOR SELECT TO crimson_paid_data USING(public.has_subscription_access(user_id));
CREATE TABLE account_deletions(cognito_sub TEXT PRIMARY KEY,requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
REVOKE ALL ON account_deletions FROM PUBLIC;
ALTER TABLE sync_accounts ADD COLUMN floor_revision BIGINT NOT NULL DEFAULT 0;
ALTER TABLE sync_changes ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE sync_receipts ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
CREATE INDEX sync_changes_retention ON sync_changes(created_at);
CREATE INDEX sync_receipts_retention ON sync_receipts(created_at);
ALTER TABLE sync_resets ADD COLUMN revision BIGINT NOT NULL DEFAULT 0;
