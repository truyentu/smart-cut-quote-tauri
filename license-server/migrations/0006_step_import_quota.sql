-- Milestone 3: Composite index for fast 3D STEP daily & lifetime quota queries on saas_usage_events
-- 100% compatible with existing 0005 schema (zero table rebuilds or column dependencies).

CREATE INDEX IF NOT EXISTS idx_saas_usage_events_user_action
  ON saas_usage_events(user_id, action, usage_date_vn);
