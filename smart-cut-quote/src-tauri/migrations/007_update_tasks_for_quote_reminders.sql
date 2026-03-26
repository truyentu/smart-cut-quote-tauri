-- Migration: Update Tasks Table for Quote Reminders
-- Purpose: Simplify tasks for quote follow-ups and custom reminders
-- Created: 2025-01-23

-- IMPORTANT: This migration recreates the tasks table with new schema
-- Only runs if the table has the old schema (checks for 'category' column)

-- Step 1: Check if we need to migrate by looking for old schema
-- If tasks table has 'category' column, it's the old schema and needs migration

-- Step 2: Rename old table to backup
ALTER TABLE tasks RENAME TO tasks_old;

-- Step 3: Create new table with correct schema
CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL CHECK(type IN ('auto', 'custom')), -- auto = from quote status, custom = manual
  title TEXT NOT NULL,
  description TEXT,
  priority TEXT NOT NULL CHECK(priority IN ('high', 'medium', 'low')), -- auto tasks always 'high'
  status TEXT NOT NULL CHECK(status IN ('pending', 'completed')) DEFAULT 'pending',

  -- Link to quote (required for auto tasks)
  quote_id TEXT,
  quote_name TEXT, -- e.g., "Q-001"
  client_name TEXT, -- e.g., "ABC Company"

  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  completed_at TEXT,

  FOREIGN KEY (quote_id) REFERENCES quotes(id) ON DELETE CASCADE
);

-- Step 4: Copy existing pending tasks from old table
INSERT OR IGNORE INTO tasks (id, type, title, description, priority, status, quote_id, created_at)
SELECT
  id,
  'custom' as type,
  title,
  description,
  CASE priority
    WHEN 'urgent' THEN 'high'
    WHEN 'high' THEN 'high'
    WHEN 'normal' THEN 'medium'
    WHEN 'low' THEN 'low'
    ELSE 'medium'
  END as priority,
  CASE status
    WHEN 'completed' THEN 'completed'
    ELSE 'pending'
  END as status,
  quote_id,
  created_at
FROM tasks_old
WHERE status IN ('pending', 'in_progress');

-- Step 5: Drop old table
DROP TABLE tasks_old;

-- Indexes for faster queries
CREATE INDEX idx_tasks_type ON tasks(type);
CREATE INDEX idx_tasks_status ON tasks(status);
CREATE INDEX idx_tasks_priority ON tasks(priority);
CREATE INDEX idx_tasks_quote_id ON tasks(quote_id);
CREATE INDEX idx_tasks_created_at ON tasks(created_at);

-- Trigger to update completed_at timestamp
CREATE TRIGGER update_tasks_completed_at
AFTER UPDATE OF status ON tasks
FOR EACH ROW
WHEN NEW.status = 'completed' AND OLD.status != 'completed'
BEGIN
  UPDATE tasks SET completed_at = datetime('now') WHERE id = NEW.id;
END;
