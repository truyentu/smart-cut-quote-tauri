-- Phase 4: Phone + Zalo 0377472967 Verification, Daily Trial Quota (5 Quotes / 5 MiniCAD UTC+7) & Sales CRM
-- Safe table rebuild for live Cloudflare D1 (`smartcut_license`):
-- Preserves 100% of existing email accounts in `saas_users`, `saas_workspaces`, and `saas_workspace_files`
-- without triggering ON DELETE CASCADE wipes during parent rebuild.

PRAGMA defer_foreign_keys = ON;

-- 1. Snapshot child tables into plain temporary tables WITHOUT foreign-key references
CREATE TABLE _tmp_saas_workspaces_mig5 (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  license_key TEXT NOT NULL,
  db_revision INTEGER NOT NULL DEFAULT 0,
  db_sha256 TEXT,
  db_size_bytes INTEGER NOT NULL DEFAULT 0,
  storage_used_bytes INTEGER NOT NULL DEFAULT 0,
  storage_quota_bytes INTEGER NOT NULL DEFAULT 524288000,
  updated_at INTEGER NOT NULL
);

INSERT INTO _tmp_saas_workspaces_mig5 (
  id, owner_user_id, license_key, db_revision, db_sha256,
  db_size_bytes, storage_used_bytes, storage_quota_bytes, updated_at
)
SELECT
  id, owner_user_id, license_key, db_revision, db_sha256,
  db_size_bytes, storage_used_bytes, storage_quota_bytes, updated_at
FROM saas_workspaces;

CREATE TABLE _tmp_saas_workspace_files_mig5 (
  workspace_id TEXT NOT NULL,
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, sha256)
);

INSERT INTO _tmp_saas_workspace_files_mig5 (
  workspace_id, sha256, size_bytes, content_type, created_at
)
SELECT
  workspace_id, sha256, size_bytes, content_type, created_at
FROM saas_workspace_files;

-- 2. Create upgraded saas_users table with nullable email + phone/Zalo/CRM columns
CREATE TABLE saas_users_v5 (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  company_name TEXT NOT NULL,
  phone TEXT,
  phone_e164 TEXT UNIQUE,
  phone_display TEXT,
  phone_verified_at INTEGER,
  zalo_verify_code TEXT,
  verify_method TEXT,
  lead_status TEXT NOT NULL DEFAULT 'pending_zalo',
  sales_notes TEXT,
  total_quotes_created INTEGER NOT NULL DEFAULT 0,
  total_minicad_opens INTEGER NOT NULL DEFAULT 0,
  last_active_at INTEGER,
  password_reset_code_hash TEXT,
  password_reset_expires_at INTEGER,
  token_version INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
);

-- Copy 100% of legacy email accounts, grandfathering them as verified so zero existing accounts are locked out
INSERT INTO saas_users_v5 (
  id, email, password_hash, company_name, phone,
  phone_e164, phone_display, phone_verified_at, zalo_verify_code, verify_method,
  lead_status, sales_notes, total_quotes_created, total_minicad_opens, last_active_at,
  password_reset_code_hash, password_reset_expires_at,
  token_version, created_at, last_login_at
)
SELECT
  u.id,
  u.email,
  u.password_hash,
  u.company_name,
  u.phone,
  NULL,
  u.phone,
  u.created_at,
  NULL,
  NULL,
  CASE
    WHEN EXISTS (
      SELECT 1
      FROM _tmp_saas_workspaces_mig5 w
      JOIN licenses l ON l.key = w.license_key
      WHERE w.owner_user_id = u.id
        AND l.revoked = 0
        AND l.expires_at > CAST(strftime('%s', 'now') AS INTEGER)
        AND LOWER(l.plan) NOT LIKE 'trial%'
    ) THEN 'paid'
    WHEN EXISTS (
      SELECT 1
      FROM _tmp_saas_workspaces_mig5 w
      JOIN licenses l ON l.key = w.license_key
      WHERE w.owner_user_id = u.id
        AND (l.revoked = 1 OR l.expires_at <= CAST(strftime('%s', 'now') AS INTEGER))
    ) THEN 'expired'
    ELSE 'trial_active'
  END,
  NULL,
  0,
  0,
  COALESCE(u.last_login_at, u.created_at),
  NULL,
  NULL,
  u.token_version,
  u.created_at,
  u.last_login_at
FROM saas_users u;

-- 3. Drop original tables leaf-to-parent so NO ON DELETE CASCADE affects preserved staging data
DROP TABLE saas_workspace_files;
DROP TABLE saas_workspaces;
DROP TABLE saas_users;

-- 4. Promote rebuilt saas_users and restore saas_workspaces + saas_workspace_files with original FKs
ALTER TABLE saas_users_v5 RENAME TO saas_users;

CREATE INDEX idx_saas_users_lead_status ON saas_users(lead_status);
CREATE INDEX idx_saas_users_zalo_code ON saas_users(zalo_verify_code);
CREATE INDEX idx_saas_users_last_active ON saas_users(last_active_at);

CREATE TABLE saas_workspaces (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL UNIQUE REFERENCES saas_users(id) ON DELETE CASCADE,
  license_key TEXT NOT NULL REFERENCES licenses(key),
  db_revision INTEGER NOT NULL DEFAULT 0,
  db_sha256 TEXT,
  db_size_bytes INTEGER NOT NULL DEFAULT 0,
  storage_used_bytes INTEGER NOT NULL DEFAULT 0,
  storage_quota_bytes INTEGER NOT NULL DEFAULT 524288000,
  updated_at INTEGER NOT NULL
);

INSERT INTO saas_workspaces (
  id, owner_user_id, license_key, db_revision, db_sha256,
  db_size_bytes, storage_used_bytes, storage_quota_bytes, updated_at
)
SELECT
  id, owner_user_id, license_key, db_revision, db_sha256,
  db_size_bytes, storage_used_bytes, storage_quota_bytes, updated_at
FROM _tmp_saas_workspaces_mig5;

CREATE INDEX idx_saas_workspaces_license ON saas_workspaces(license_key);

CREATE TABLE saas_workspace_files (
  workspace_id TEXT NOT NULL REFERENCES saas_workspaces(id) ON DELETE CASCADE,
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, sha256)
);

INSERT INTO saas_workspace_files (
  workspace_id, sha256, size_bytes, content_type, created_at
)
SELECT
  workspace_id, sha256, size_bytes, content_type, created_at
FROM _tmp_saas_workspace_files_mig5;

DROP TABLE _tmp_saas_workspace_files_mig5;
DROP TABLE _tmp_saas_workspaces_mig5;

-- 5. Daily trial usage counters (UTC+7 Vietnam server clock) & idempotency guard
CREATE TABLE saas_daily_usage (
  user_id TEXT NOT NULL REFERENCES saas_users(id) ON DELETE CASCADE,
  usage_date_vn TEXT NOT NULL,
  quotes_used INTEGER NOT NULL DEFAULT 0,
  minicad_used INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, usage_date_vn)
);

CREATE TABLE saas_usage_events (
  idempotency_key TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES saas_users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  usage_date_vn TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX idx_saas_usage_events_user_date ON saas_usage_events(user_id, usage_date_vn);
