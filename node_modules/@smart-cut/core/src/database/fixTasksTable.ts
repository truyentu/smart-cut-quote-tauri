/**
 * Manual fix for tasks table schema
 * Run this once to recreate the tasks table with correct schema
 */

import { execute, query } from './connection';

export async function fixTasksTableSchema(): Promise<void> {
  try {
    console.log('🔧 Fixing tasks table schema...');

    // Check if table has old schema by checking for 'category' column
    const tableInfo = await query<{ name: string }>(
      "PRAGMA table_info(tasks)"
    );

    const hasOldSchema = tableInfo.some(col => col.name === 'category');
    const hasNewSchema = tableInfo.some(col => col.name === 'type');

    if (hasNewSchema && !hasOldSchema) {
      console.log('✅ Tasks table already has correct schema');
      return;
    }

    if (!hasOldSchema && !hasNewSchema) {
      console.log('⚠️ Tasks table not found or has unknown schema');
      return;
    }

    console.log('🔄 Recreating tasks table with new schema...');

    // Step 1: Rename old table
    await execute('ALTER TABLE tasks RENAME TO tasks_old');

    // Step 2: Create new table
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
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        completed_at TEXT,
        FOREIGN KEY (quote_id) REFERENCES quotes(id) ON DELETE CASCADE
      )
    `);

    // Step 3: Migrate old data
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

    // Step 4: Drop old table
    await execute('DROP TABLE tasks_old');

    // Step 5: Create indexes
    await execute('CREATE INDEX IF NOT EXISTS idx_tasks_type ON tasks(type)');
    await execute('CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status)');
    await execute('CREATE INDEX IF NOT EXISTS idx_tasks_priority ON tasks(priority)');
    await execute('CREATE INDEX IF NOT EXISTS idx_tasks_quote_id ON tasks(quote_id)');
    await execute('CREATE INDEX IF NOT EXISTS idx_tasks_created_at ON tasks(created_at)');

    // Step 6: Create trigger
    await execute(`
      CREATE TRIGGER IF NOT EXISTS update_tasks_completed_at
      AFTER UPDATE OF status ON tasks
      FOR EACH ROW
      WHEN NEW.status = 'completed' AND OLD.status != 'completed'
      BEGIN
        UPDATE tasks SET completed_at = datetime('now') WHERE id = NEW.id;
      END
    `);

    console.log('✅ Tasks table schema fixed successfully!');
  } catch (err) {
    console.error('❌ Failed to fix tasks table schema:', err);
    throw err;
  }
}

export default { fixTasksTableSchema };
