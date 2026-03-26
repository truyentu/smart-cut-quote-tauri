/**
 * Abstract Database Connection
 * Platform adapters (TauriDatabase, SupabaseDatabase) inject via initDatabase()
 */
import type { IDatabase } from '../interfaces/IDatabase';

let _db: IDatabase | null = null;

export function initDatabase(db: IDatabase): void {
  _db = db;
  console.log('Database adapter initialized');
}

function getAdapter(): IDatabase {
  if (!_db) throw new Error('@smart-cut/core: Database not initialized. Call initDatabase() first.');
  return _db;
}

// EXACT SAME SIGNATURES as the old Tauri connection.ts
// All repos use: import { query, execute } from './connection'
// These function names and signatures MUST match exactly.
export async function query<T>(sql: string, params: any[] = []): Promise<T[]> {
  return getAdapter().query<T>(sql, params);
}

export async function execute(sql: string, params: any[] = []): Promise<{ lastInsertId: number; rowsAffected: number }> {
  return getAdapter().execute(sql, params);
}

/**
 * Execute multiple queries in a transaction
 */
export async function transaction<T>(callback: (db: { execute: typeof execute; query: typeof query }) => Promise<T>): Promise<T> {
  const adapter = getAdapter();
  try {
    await adapter.execute('BEGIN TRANSACTION');
    const result = await callback({ execute, query });
    await adapter.execute('COMMIT');
    return result;
  } catch (error) {
    await adapter.execute('ROLLBACK');
    throw error;
  }
}

export async function getDatabase(): Promise<IDatabase> {
  return getAdapter();
}

export async function closeDatabase(): Promise<void> {
  console.log('closeDatabase() called — delegate to platform adapter');
}

export default {
  getDatabase,
  closeDatabase,
  query,
  execute,
  transaction,
};
