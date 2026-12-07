-- Phase 2: SmartCut Web SaaS Users, Workspaces, File Quota Ledger & D1 Chunked Blob Fallback
CREATE TABLE saas_users (
  id TEXT PRIMARY KEY,                       -- UUID v4
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,               -- pbkdf2_sha256$100000$<salt_b64>$<hash_b64>
  company_name TEXT NOT NULL,
  phone TEXT,
  token_version INTEGER NOT NULL DEFAULT 1,  -- Incremented on password change / logout-all
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
);

CREATE TABLE saas_workspaces (
  id TEXT PRIMARY KEY,                       -- UUID v4
  owner_user_id TEXT NOT NULL UNIQUE REFERENCES saas_users(id) ON DELETE CASCADE,
  license_key TEXT NOT NULL REFERENCES licenses(key),
  db_revision INTEGER NOT NULL DEFAULT 0,    -- Optimistic lock counter
  db_sha256 TEXT,
  db_size_bytes INTEGER NOT NULL DEFAULT 0,
  storage_used_bytes INTEGER NOT NULL DEFAULT 0,
  storage_quota_bytes INTEGER NOT NULL DEFAULT 524288000, -- Default 500 MB / workshop
  updated_at INTEGER NOT NULL
);

CREATE INDEX idx_saas_workspaces_license ON saas_workspaces(license_key);

CREATE TABLE saas_workspace_files (
  workspace_id TEXT NOT NULL REFERENCES saas_workspaces(id) ON DELETE CASCADE,
  sha256 TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (workspace_id, sha256)
);

CREATE TABLE saas_blob_chunks (
  blob_key TEXT NOT NULL,
  chunk_index INTEGER NOT NULL,
  total_chunks INTEGER NOT NULL,
  total_bytes INTEGER NOT NULL,
  content_type TEXT NOT NULL DEFAULT 'application/octet-stream',
  etag TEXT,
  data BLOB NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (blob_key, chunk_index)
);
