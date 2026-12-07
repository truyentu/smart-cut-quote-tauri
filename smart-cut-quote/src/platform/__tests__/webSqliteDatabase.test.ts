import { describe, it, expect } from 'vitest';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWebSqliteDatabase } from '../web/WebSqliteDatabase';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const sqlWasmPath = path.resolve(testDir, '../../../public/wasm/sql-wasm.wasm');

describe('WebSqliteDatabase (sql.js WASM + 7 Registered Migrations)', () => {
  it('bootstraps all 7 registered migrations idempotently and supports parameterized query/execute + binary snapshot restore', async () => {
    const db = await createWebSqliteDatabase({
      disableIndexedDb: true,
      locateFile: () => sqlWasmPath,
    });

    const materials = await db.query<{ id: string; name: string }>(
      'SELECT id, name FROM material_stock WHERE is_active = ? LIMIT 5',
      [1],
    );
    expect(Array.isArray(materials)).toBe(true);
    expect(materials.length).toBeGreaterThan(0);

    await db.execute(
      `INSERT INTO quotes (id, quote_number, client_id, status, total) VALUES (?, ?, ?, ?, ?)`,
      ['web_q_1', 'WQ-0001', 'cash_sales', 'draft', 2450000],
    );

    const exportedBytes = db.exportBytes();
    expect(exportedBytes.byteLength).toBeGreaterThan(4096);

    const restoredDb = await createWebSqliteDatabase({
      disableIndexedDb: true,
      initialBytes: exportedBytes,
      locateFile: () => sqlWasmPath,
    });

    const rows = await restoredDb.query<{ quote_number: string; total: number }>(
      'SELECT quote_number, total FROM quotes WHERE id = ?',
      ['web_q_1'],
    );
    expect(rows).toEqual([{ quote_number: 'WQ-0001', total: 2450000 }]);
  });

  it('suppresses spurious mutation events on 0-row DML statements (no-op DELETE/UPDATE/INSERT OR IGNORE) while firing on real writes', async () => {
    let mutationCount = 0;
    const db = await createWebSqliteDatabase({
      disableIndexedDb: true,
      locateFile: () => sqlWasmPath,
      onMutation: () => {
        mutationCount += 1;
      },
    });

    // 0-row DELETE (like Dashboard cleanupOrphanedAutoTasks) -> MUST NOT fire onMutation
    const noopDel = await db.execute(
      `DELETE FROM tasks WHERE type = 'auto' AND quote_id NOT IN (SELECT id FROM quotes WHERE status = 'sent')`,
    );
    expect(noopDel.rowsAffected).toBe(0);
    expect(mutationCount).toBe(0);

    // 0-row transaction -> MUST NOT fire onMutation on COMMIT
    await db.execute('BEGIN');
    await db.execute(`UPDATE quotes SET total = 100 WHERE id = 'non_existent_quote_id'`);
    await db.execute('COMMIT');
    expect(mutationCount).toBe(0);

    // Real INSERT -> fires onMutation once
    const realIns = await db.execute(
      `INSERT INTO quotes (id, quote_number, client_id, status, total) VALUES (?, ?, ?, ?, ?)`,
      ['web_q_real', 'WQ-REAL-1', 'cash_sales', 'sent', 500000],
    );
    expect(realIns.rowsAffected).toBe(1);
    expect(mutationCount).toBe(1);

    // Duplicate INSERT OR IGNORE -> 0 rows modified, MUST NOT fire onMutation
    const dupIns = await db.execute(
      `INSERT OR IGNORE INTO quotes (id, quote_number, client_id, status, total) VALUES (?, ?, ?, ?, ?)`,
      ['web_q_real', 'WQ-REAL-1', 'cash_sales', 'sent', 500000],
    );
    expect(dupIns.rowsAffected).toBe(0);
    expect(mutationCount).toBe(1);
  });
});
