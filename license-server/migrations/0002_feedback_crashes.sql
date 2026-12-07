CREATE TABLE feedback_reports (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,                 -- 'crash' | 'bug' | 'feature' | 'feedback'
  source TEXT NOT NULL,               -- 'auto_crash' | 'user_feedback'
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  contact TEXT,
  license_key TEXT,
  customer_name TEXT,
  customer_email TEXT,
  app_version TEXT,
  os_info TEXT,
  route TEXT,
  error_hash TEXT,
  occurrences INTEGER NOT NULL DEFAULT 1,
  diagnostics_json TEXT,
  screenshot_data TEXT,
  dxf_name TEXT,
  dxf_content TEXT,
  status TEXT NOT NULL DEFAULT 'new', -- 'new' | 'in_progress' | 'resolved'
  admin_note TEXT,
  telegram_sent INTEGER NOT NULL DEFAULT 0,
  ip TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_feedback_created ON feedback_reports(created_at DESC);
CREATE INDEX idx_feedback_status ON feedback_reports(status);
CREATE INDEX idx_feedback_kind ON feedback_reports(kind);
CREATE INDEX idx_feedback_error_hash ON feedback_reports(error_hash);
CREATE INDEX idx_feedback_license ON feedback_reports(license_key);
