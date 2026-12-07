/**
 * Safe legacy schema check for `tasks` table.
 * Migrations 012 + 014 handle full schema setup; this helper ensures v3 columns
 * exist if an unmigrated legacy SQLite file is opened, without ever dropping v2/v3 data.
 */

import { execute, query } from './connection';

let verifiedInSession = false;

export function resetTasksSchemaVerifyCacheForTest(): void {
  verifiedInSession = false;
}

export async function fixTasksTableSchema(): Promise<void> {
  if (verifiedInSession) return;

  const tableInfo = await query<{ name: string }>('PRAGMA table_info(tasks)');
  if (tableInfo.length === 0) {
    return;
  }

  const colNames = new Set(tableInfo.map((col) => col.name));

  // Modern schema already has `type` ('auto' | 'custom')
  if (colNames.has('type')) {
    if (!colNames.has('task_category')) {
      await execute("ALTER TABLE tasks ADD COLUMN task_category TEXT NOT NULL DEFAULT 'other'");
      await execute("UPDATE tasks SET task_category = 'auto_quote' WHERE type = 'auto'");
    }
    if (!colNames.has('due_at')) {
      await execute('ALTER TABLE tasks ADD COLUMN due_at TEXT');
    }
    if (!colNames.has('snoozed_until')) {
      await execute('ALTER TABLE tasks ADD COLUMN snoozed_until TEXT');
    }
    if (!colNames.has('client_phone')) {
      await execute('ALTER TABLE tasks ADD COLUMN client_phone TEXT');
    }
    if (!colNames.has('quote_total')) {
      await execute('ALTER TABLE tasks ADD COLUMN quote_total REAL');
    }
    verifiedInSession = true;
    return;
  }

  // Legacy v1 schema (`005_add_tasks.sql` before `012`)
  await execute('ALTER TABLE tasks RENAME TO tasks_old');
  await execute(`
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
      task_category TEXT NOT NULL DEFAULT 'other',
      due_at TEXT,
      snoozed_until TEXT,
      client_phone TEXT,
      quote_total REAL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      completed_at TEXT,
      FOREIGN KEY (quote_id) REFERENCES quotes(id) ON DELETE CASCADE
    )
  `);

  await execute(`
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
    WHERE status IN ('pending', 'in_progress', 'completed')
  `);

  await execute('DROP TABLE tasks_old');
  await execute('CREATE INDEX IF NOT EXISTS idx_tasks_type ON tasks(type)');
  await execute('CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status)');
  await execute('CREATE INDEX IF NOT EXISTS idx_tasks_priority ON tasks(priority)');
  await execute('CREATE INDEX IF NOT EXISTS idx_tasks_quote_id ON tasks(quote_id)');
  await execute('CREATE INDEX IF NOT EXISTS idx_tasks_created_at ON tasks(created_at)');
  await execute('CREATE INDEX IF NOT EXISTS idx_tasks_category_v3 ON tasks(task_category)');
  await execute('CREATE INDEX IF NOT EXISTS idx_tasks_due_at_v3 ON tasks(due_at)');

  await execute(`
    CREATE TRIGGER IF NOT EXISTS update_tasks_completed_at
    AFTER UPDATE OF status ON tasks
    FOR EACH ROW
    WHEN NEW.status = 'completed' AND OLD.status != 'completed'
    BEGIN
      UPDATE tasks SET completed_at = datetime('now') WHERE id = NEW.id;
    END
  `);

  verifiedInSession = true;
}

export default { fixTasksTableSchema, resetTasksSchemaVerifyCacheForTest };
