-- Migration 009 (file 014): Dashboard Tasks & Reminders v3 Workshop UX
-- Non-destructively adds workshop categories, due dates, 24h auto-quote snooze,
-- and quote/client contact context to `tasks`.

ALTER TABLE tasks ADD COLUMN task_category TEXT NOT NULL DEFAULT 'other';
ALTER TABLE tasks ADD COLUMN due_at TEXT;
ALTER TABLE tasks ADD COLUMN snoozed_until TEXT;
ALTER TABLE tasks ADD COLUMN client_phone TEXT;
ALTER TABLE tasks ADD COLUMN quote_total REAL;

-- Backfill existing auto-generated quote follow-up tasks
UPDATE tasks
SET task_category = 'auto_quote'
WHERE type = 'auto';

-- Backfill quote_total and client_phone on any task already linked to a quote
UPDATE tasks
SET quote_total = (
      SELECT q.total
      FROM quotes q
      WHERE q.id = tasks.quote_id
    ),
    client_phone = (
      SELECT c.phone
      FROM quotes q
      LEFT JOIN clients c ON c.id = q.client_id
      WHERE q.id = tasks.quote_id
    )
WHERE quote_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_tasks_category_v3 ON tasks(task_category);
CREATE INDEX IF NOT EXISTS idx_tasks_due_at_v3 ON tasks(due_at);
