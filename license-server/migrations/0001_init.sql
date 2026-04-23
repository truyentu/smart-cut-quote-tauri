CREATE TABLE licenses (
  key TEXT PRIMARY KEY,              -- e.g. SCQ-XXXX-XXXX-XXXX-XXXX
  customer_email TEXT NOT NULL,
  customer_name TEXT,
  plan TEXT NOT NULL,                -- 'subscription_1y'
  max_machines INTEGER NOT NULL DEFAULT 1,
  issued_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked INTEGER NOT NULL DEFAULT 0,
  notes TEXT
);

CREATE TABLE machines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  license_key TEXT NOT NULL REFERENCES licenses(key) ON DELETE CASCADE,
  fingerprint TEXT NOT NULL,
  activated_at INTEGER NOT NULL,
  last_verified_at INTEGER,
  os TEXT,
  hostname TEXT,
  UNIQUE(license_key, fingerprint)
);
CREATE INDEX idx_machines_fp ON machines(fingerprint);

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ts INTEGER NOT NULL,
  event TEXT NOT NULL,               -- 'activate','verify','revoke','admin'
  license_key TEXT,
  fingerprint TEXT,
  ip TEXT,
  ok INTEGER NOT NULL,
  detail TEXT
);
CREATE INDEX idx_audit_key ON audit_log(license_key);
