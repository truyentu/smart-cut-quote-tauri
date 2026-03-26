-- Quote revision history
CREATE TABLE IF NOT EXISTS quote_revisions (
  id TEXT PRIMARY KEY,
  quote_id TEXT NOT NULL,
  revision_number INTEGER NOT NULL,
  data TEXT NOT NULL,        -- JSON snapshot of quote at this revision
  total REAL NOT NULL,
  change_summary TEXT,       -- "Changed material from Inox to Steel"
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (quote_id) REFERENCES quotes(id)
);

CREATE INDEX IF NOT EXISTS idx_revisions_quote ON quote_revisions(quote_id);

-- Add validity_days column to quotes if not exists
-- Default 30 days validity for quotes
ALTER TABLE quotes ADD COLUMN validity_days INTEGER DEFAULT 30;
