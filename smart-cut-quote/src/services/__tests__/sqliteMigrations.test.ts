import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { maskLicenseKey } from '../../components/Layout/Header';
import { computeCrashSignature } from '../feedbackService';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(testDir, '../../../src-tauri/migrations');

const REGISTERED_MIGRATIONS = [
  '001_initial_schema.sql',
  '002_simplify_operations.sql',
  '003_add_material_pricing.sql',
  '004_add_nesting_settings.sql',
  '005_add_tasks.sql',
  '006_add_production_tracking.sql',
  '012_consolidated_revisions_tasks_settings.sql',
];

describe('P2 Hardening: SQLite Migrations 001..007, SQL Parameterization & Key Masking', () => {
  it('applies all 7 registered SQLite migrations cleanly on a fresh database without duplicate column errors (MED-04)', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON;');

    for (const file of REGISTERED_MIGRATIONS) {
      const sql = fs.readFileSync(path.join(migrationsDir, file), 'utf8');
      db.exec(sql);
    }

    // Verify quote_revisions exists and works
    db.exec(`INSERT INTO quotes (id, quote_number, client_id, status, total) VALUES ('q1', 'Q-001', 'cash_sales', 'sent', 1500)`);
    db.exec(
      `INSERT INTO quote_revisions (id, quote_id, revision_number, data, total, change_summary)
       VALUES ('rev_1', 'q1', 1, '{"items":[]}', 1500, 'Initial snapshot')`,
    );
    const rev = db.prepare('SELECT revision_number, total FROM quote_revisions WHERE quote_id = ?').get('q1') as {
      revision_number: number;
      total: number;
    };
    expect(rev).toEqual({ revision_number: 1, total: 1500 });

    // Verify tasks table has v2 schema (`type`, `quote_name`, `client_name`)
    db.exec(
      `INSERT INTO tasks (id, type, title, priority, status, quote_id, quote_name, client_name)
       VALUES ('t_auto_1', 'auto', 'Follow up Q-001', 'high', 'pending', 'q1', 'Q-001', 'CASH SALES')`,
    );
    const task = db.prepare('SELECT type, quote_name FROM tasks WHERE id = ?').get('t_auto_1') as {
      type: string;
      quote_name: string;
    };
    expect(task).toEqual({ type: 'auto', quote_name: 'Q-001' });

    // Verify volume_discount_tiers setting exists
    const tiers = db.prepare('SELECT value FROM settings WHERE key = ?').get('volume_discount_tiers') as {
      value: string;
    };
    expect(JSON.parse(tiers.value)).toHaveLength(3);
    db.close();
  });

  it('preserves existing tasks whether upgrading from 005 schema OR from fixTasksTableSchema() runtime upgrade under PRAGMA foreign_keys = ON (MED-04)', () => {
    // Case A: Upgrading from 001..006 where tasks still has old 005 schema + 'sent' quote + orphan quote_id
    const dbOld = new DatabaseSync(':memory:');
    for (const file of REGISTERED_MIGRATIONS.slice(0, 6)) {
      dbOld.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
    dbOld.exec(`INSERT INTO quotes (id, quote_number, client_id, status, total) VALUES ('q_sent', 'CS0001', 'cash_sales', 'sent', 500)`);
    dbOld.exec(
      `INSERT INTO tasks (id, title, description, category, priority, status)
       VALUES ('legacy_t1', 'Check laser nozzle', '1.5mm nozzle', 'system_maintenance', 'urgent', 'in_progress')`,
    );
    // Simulate historical task pointing to a deleted quote (created when FK pragma was off)
    dbOld.exec('PRAGMA foreign_keys = OFF;');
    dbOld.exec(
      `INSERT INTO tasks (id, title, description, category, priority, status, quote_id)
       VALUES ('legacy_orphan', 'Old deleted quote follow-up', 'orphan', 'quote_followup', 'high', 'pending', 'deleted_quote_999')`,
    );
    // sqlx / tauri-plugin-sql executes migrations with PRAGMA foreign_keys = ON!
    dbOld.exec('PRAGMA foreign_keys = ON;');

    dbOld.exec(fs.readFileSync(path.join(migrationsDir, '012_consolidated_revisions_tasks_settings.sql'), 'utf8'));
    const migratedCustom = dbOld.prepare('SELECT type, priority, status FROM tasks WHERE id = ?').get('legacy_t1') as {
      type: string;
      priority: string;
      status: string;
    };
    expect(migratedCustom).toEqual({ type: 'custom', priority: 'high', status: 'pending' });
    const migratedOrphan = dbOld.prepare('SELECT quote_id, status FROM tasks WHERE id = ?').get('legacy_orphan') as {
      quote_id: string | null;
      status: string;
    };
    expect(migratedOrphan).toEqual({ quote_id: null, status: 'pending' });
    const autoPopulated = dbOld.prepare('SELECT type, quote_name, client_name FROM tasks WHERE quote_id = ?').get('q_sent') as {
      type: string;
      quote_name: string;
      client_name: string;
    };
    expect(autoPopulated).toEqual({ type: 'auto', quote_name: 'CS0001', client_name: 'CASH SALES' });
    dbOld.close();

    // Case B: Upgrading when fixTasksTableSchema() had ALREADY converted tasks to v2 schema (without FK constraint)
    const dbAlreadyV2 = new DatabaseSync(':memory:');
    for (const file of REGISTERED_MIGRATIONS.slice(0, 6)) {
      dbAlreadyV2.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
    dbAlreadyV2.exec('DROP TABLE tasks');
    dbAlreadyV2.exec(`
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
        completed_at TEXT
      )
    `);
    dbAlreadyV2.exec(`INSERT INTO quotes (id, quote_number, client_id, status, total) VALUES ('q2', 'CS0002', 'cash_sales', 'sent', 800)`);
    dbAlreadyV2.exec(
      `INSERT INTO tasks (id, type, title, priority, status, quote_id, quote_name, client_name)
       VALUES ('task_q2_auto', 'auto', 'Liên hệ với CASH SALES để xác nhận đơn hàng CS0002', 'high', 'pending', 'q2', 'CS0002', 'CASH SALES')`,
    );
    dbAlreadyV2.exec(
      `INSERT INTO tasks (id, type, title, priority, status, quote_id, quote_name, client_name)
       VALUES ('task_orphan_v2', 'custom', 'Custom reminder with stale quote ref', 'medium', 'pending', 'missing_quote_id', 'CS9999', 'OLD CO')`,
    );
    dbAlreadyV2.exec('PRAGMA foreign_keys = ON;');

    dbAlreadyV2.exec(fs.readFileSync(path.join(migrationsDir, '012_consolidated_revisions_tasks_settings.sql'), 'utf8'));
    const preservedAuto = dbAlreadyV2.prepare('SELECT type, quote_name FROM tasks WHERE id = ?').get('task_q2_auto') as {
      type: string;
      quote_name: string;
    };
    expect(preservedAuto).toEqual({ type: 'auto', quote_name: 'CS0002' });
    const preservedOrphanV2 = dbAlreadyV2.prepare('SELECT type, quote_id FROM tasks WHERE id = ?').get('task_orphan_v2') as {
      type: string;
      quote_id: string | null;
    };
    expect(preservedOrphanV2).toEqual({ type: 'custom', quote_id: null });
    dbAlreadyV2.close();
  });

  it('masks license keys in Header and generates server-compliant 16-hex crash signatures (LOW-03)', () => {
    expect(maskLicenseKey('SCQ-ABCD-EFGH-IJKL-MNOP')).toBe('SCQ-****-****-****-MNOP');
    expect(maskLicenseKey('SHORTKEY99')).toBe('SHO****EY99');
    expect(maskLicenseKey('')).toBe('[Company Name]');

    const hash = computeCrashSignature('react', 'TypeError: boom', 'at App.tsx:10');
    expect(hash).toMatch(/^[a-f0-9]{16}$/);
    expect(hash.startsWith('sig-')).toBe(false);
  });

  it('parameterizes periodDays in analyticsRepository instead of interpolating SQL strings (HARD-03)', async () => {
    const conn = await import('@smart-cut/core/database/connection');
    const spy = vi.spyOn(conn, 'query').mockResolvedValue([]);
    const { getCustomerAnalytics, getCustomerTimeline } = await import(
      '@smart-cut/core/database/analyticsRepository'
    );

    await getCustomerAnalytics('client_1', 30);
    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining("datetime('now', ?)"),
      ['-30 days', 'client_1'],
    );

    spy.mockClear();
    await getCustomerTimeline('client_1', 90);
    expect(spy).toHaveBeenCalledWith(
      expect.stringContaining("datetime('now', ?)"),
      ['client_1', '-90 days'],
    );
    spy.mockRestore();
  });
});
