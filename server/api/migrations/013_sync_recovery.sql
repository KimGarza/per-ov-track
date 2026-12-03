-- Recovery copies stay private to the server; clients do not resolve sync internals.
CREATE TABLE sync_recovery(user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,operation_id TEXT NOT NULL,key TEXT NOT NULL,local_value JSONB,remote_value JSONB,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(user_id,operation_id,key));
ALTER TABLE sync_recovery ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sync_recovery FROM PUBLIC;
GRANT SELECT,INSERT,DELETE ON sync_recovery TO crimson_paid_data;
CREATE POLICY paid_owner_access ON sync_recovery FOR ALL TO crimson_paid_data USING(public.has_subscription_access(user_id)) WITH CHECK(public.has_subscription_access(user_id));
CREATE INDEX sync_recovery_retention ON sync_recovery(user_id,created_at);
