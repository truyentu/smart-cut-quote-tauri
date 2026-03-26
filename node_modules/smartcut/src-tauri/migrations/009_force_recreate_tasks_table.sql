-- Migration: Force Recreate Tasks Table
-- Purpose: Fix tasks table schema for quote reminders feature
-- Created: 2025-01-23

-- This migration forcefully recreates the tasks table with the correct schema
-- It preserves any existing pending tasks

-- Step 1: Create backup and new table
DROP TABLE IF EXISTS tasks_backup;
CREATE TABLE tasks_backup AS SELECT * FROM tasks WHERE 1=0; -- Empty backup structure

-- Copy existing data to backup (if any)
INSERT INTO tasks_backup SELECT * FROM tasks;

-- Step 2: Drop old table
DROP TABLE IF EXISTS tasks;

-- Step 3: Create new table with correct schema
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

-- Step 4: Try to migrate old data (will fail gracefully if schema doesn't match)
INSERT OR IGNORE INTO tasks (id, type, title, description, priority, status, quote_id, created_at)
SELECT
  id,
  'custom' as type,
  title,
  description,
  CASE
    WHEN priority IN ('urgent', 'high') THEN 'high'
    WHEN priority = 'normal' THEN 'medium'
    WHEN priority = 'low' THEN 'low'
    ELSE 'medium'
  END as priority,
  CASE
    WHEN status = 'completed' THEN 'completed'
    ELSE 'pending'
  END as status,
  quote_id,
  created_at
FROM tasks_backup
WHERE status IN ('pending', 'in_progress', 'completed');

-- Step 5: Clean up backup
DROP TABLE IF EXISTS tasks_backup;

-- Step 6: Create indexes
CREATE INDEX IF NOT EXISTS idx_tasks_type ON tasks(type);
CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
CREATE INDEX IF NOT EXISTS idx_tasks_priority ON tasks(priority);
CREATE INDEX IF NOT EXISTS idx_tasks_quote_id ON tasks(quote_id);
CREATE INDEX IF NOT EXISTS idx_tasks_created_at ON tasks(created_at);

-- Step 7: Create trigger for completed_at
CREATE TRIGGER IF NOT EXISTS update_tasks_completed_at
AFTER UPDATE OF status ON tasks
FOR EACH ROW
WHEN NEW.status = 'completed' AND OLD.status != 'completed'
BEGIN
  UPDATE tasks SET completed_at = datetime('now') WHERE id = NEW.id;
END;
