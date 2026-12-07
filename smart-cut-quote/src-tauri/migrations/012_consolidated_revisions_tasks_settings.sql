-- Migration 007 (file 012): Consolidated Quote Revisions, Tasks Schema Sync, Remnants & Volume Discount Settings
-- Idempotent and safe on both fresh installs (after 001..006) and upgraded installs (whether or not fixTasksTableSchema ran).
-- NOTE: `quotes.validity_days` is already defined in `001_initial_schema.sql` and must not be duplicated here.

-- 1. Quote revision history table (`MED-04`)
CREATE TABLE IF NOT EXISTS quote_revisions (
  id TEXT PRIMARY KEY,
  quote_id TEXT NOT NULL,
  revision_number INTEGER NOT NULL,
  data TEXT NOT NULL,
  total REAL NOT NULL,
  change_summary TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  FOREIGN KEY (quote_id) REFERENCES quotes(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_revisions_quote ON quote_revisions(quote_id);

-- 2. Material remnants & odd stock table
CREATE TABLE IF NOT EXISTS material_remnants (
  id TEXT PRIMARY KEY,
  material_group TEXT NOT NULL,
  material_grade TEXT NOT NULL,
  material_thickness REAL NOT NULL,
  width REAL NOT NULL,
  height REAL NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  label TEXT,
  is_remnant INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_material_remnants_lookup
  ON material_remnants(material_group, material_grade, material_thickness);

-- 3. Default volume discount tiers in settings
INSERT OR IGNORE INTO settings (key, value) VALUES (
  'volume_discount_tiers',
  '[{"minQty":10,"discountPercent":5},{"minQty":50,"discountPercent":10},{"minQty":100,"discountPercent":15}]'
);

-- 4. Synchronize `tasks` table to the v2 reminder schema (`type`, `quote_name`, `client_name`)
--    preserving rows from EITHER `005_add_tasks.sql` OR `fixTasksTableSchema()`.
DROP TRIGGER IF EXISTS update_tasks_timestamp;
DROP TRIGGER IF EXISTS update_tasks_completed_at;
DROP TABLE IF EXISTS tasks_mig_backup;

CREATE TABLE tasks_mig_backup AS SELECT * FROM tasks;

DROP TABLE IF EXISTS tasks;

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('auto', 'custom')),
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT NOT NULL CHECK(priority IN ('high', 'medium', 'low')),
  status TEXT NOT NULL CHECK(status IN ('pending', 'completed')) DEFAULT 'pending',
  quote_id TEXT,
  quote_name TEXT,
  client_name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,
  FOREIGN KEY (quote_id) REFERENCES quotes(id) ON DELETE CASCADE
);

INSERT OR IGNORE INTO tasks (
  id, type, title, description, priority, status, quote_id, quote_name, client_name, created_at, completed_at
)
SELECT
  tb.id,
  CASE
    WHEN tb.id LIKE 'task_%_auto'
      OR (tb.quote_id IS NOT NULL AND tb.title LIKE 'Liên hệ với %')
    THEN 'auto'
    ELSE 'custom'
  END AS type,
  tb.title,
  tb.description,
  CASE
    WHEN tb.priority IN ('urgent', 'high') THEN 'high'
    WHEN tb.priority IN ('normal', 'medium') THEN 'medium'
    WHEN tb.priority = 'low' THEN 'low'
    ELSE 'medium'
  END AS priority,
  CASE
    WHEN tb.status = 'completed' THEN 'completed'
    ELSE 'pending'
  END AS status,
  CASE
    WHEN tb.quote_id IS NOT NULL AND EXISTS (SELECT 1 FROM quotes q WHERE q.id = tb.quote_id)
    THEN tb.quote_id
    ELSE NULL
  END AS quote_id,
  (SELECT q.quote_number FROM quotes q WHERE q.id = tb.quote_id) AS quote_name,
  (
    SELECT c.company_name
    FROM quotes q
    LEFT JOIN clients c ON c.id = q.client_id
    WHERE q.id = tb.quote_id
  ) AS client_name,
  COALESCE(tb.created_at, datetime('now')) AS created_at,
  tb.completed_at
FROM tasks_mig_backup tb
WHERE tb.status IN ('pending', 'in_progress', 'completed');

DROP TABLE IF EXISTS tasks_mig_backup;

CREATE INDEX IF NOT EXISTS idx_tasks_type ON tasks(type);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_priority ON tasks(priority);
CREATE INDEX IF NOT EXISTS idx_tasks_quote_id ON tasks(quote_id);
CREATE INDEX IF NOT EXISTS idx_tasks_created_at ON tasks(created_at);

CREATE TRIGGER IF NOT EXISTS update_tasks_completed_at
AFTER UPDATE OF status ON tasks
FOR EACH ROW
WHEN NEW.status = 'completed' AND OLD.status != 'completed'
BEGIN
  UPDATE tasks SET completed_at = datetime('now') WHERE id = NEW.id;
END;

-- Populate missing auto-tasks for existing active 'sent' quotes
INSERT OR IGNORE INTO tasks (id, type, title, priority, status, quote_id, quote_name, client_name, created_at)
SELECT
  'task_' || q.id || '_auto' AS id,
  'auto' AS type,
  'Liên hệ với ' || COALESCE(c.company_name, 'Client') || ' để xác nhận đơn hàng ' || q.quote_number AS title,
  'high' AS priority,
  'pending' AS status,
  q.id AS quote_id,
  q.quote_number AS quote_name,
  c.company_name AS client_name,
  datetime('now') AS created_at
FROM quotes q
LEFT JOIN clients c ON q.client_id = c.id
WHERE q.status = 'sent'
  AND COALESCE(q.deleted, 0) = 0
  AND NOT EXISTS (
    SELECT 1 FROM tasks t
    WHERE t.quote_id = q.id AND t.type = 'auto'
  );
