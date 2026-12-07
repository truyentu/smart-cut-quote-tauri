-- In-Account Offers & Notifications (Targeted per Workshop or Broadcast to Verified Accounts)
-- Supports read/click/dismiss telemetry so Admin can track Offer engagement directly in CRM.

CREATE TABLE IF NOT EXISTS saas_notifications (
  id TEXT PRIMARY KEY,
  target_user_id TEXT REFERENCES saas_users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'offer',
  cta_label TEXT,
  cta_url TEXT,
  dismissible INTEGER NOT NULL DEFAULT 1,
  starts_at INTEGER NOT NULL,
  expires_at INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_saas_notifications_active_target
  ON saas_notifications(active, target_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS saas_notification_reads (
  notification_id TEXT NOT NULL REFERENCES saas_notifications(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES saas_users(id) ON DELETE CASCADE,
  seen_at INTEGER,
  clicked_at INTEGER,
  dismissed_at INTEGER,
  PRIMARY KEY (notification_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_saas_notification_reads_user
  ON saas_notification_reads(user_id, notification_id);
