-- P0/P1 PDPL Compliance (Luật 91/2025/QH15 & Nghị định 356/2025/NĐ-CP):
-- Verifiable, versioned, per-purpose consent ledger (never pre-checked).

CREATE TABLE IF NOT EXISTS saas_consent_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES saas_users(id) ON DELETE CASCADE,
  consent_version TEXT NOT NULL,
  purposes_json TEXT NOT NULL,
  consented_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_saas_consent_logs_user
  ON saas_consent_logs(user_id, consented_at DESC);
