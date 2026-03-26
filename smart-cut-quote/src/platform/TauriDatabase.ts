import Database from '@tauri-apps/plugin-sql';
import type { IDatabase } from '@smart-cut/core/interfaces';

const DB_NAME = 'sqlite:smart_cut_quote.db';
let dbInstance: Database | null = null;

async function getDb(): Promise<Database> {
  if (!dbInstance) {
    dbInstance = await Database.load(DB_NAME);
    console.log('Database connection established');
  }
  return dbInstance;
}

export const tauriDatabase: IDatabase = {
  async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    const db = await getDb();
    return db.select<T[]>(sql, params);
  },
  async execute(sql: string, params: unknown[] = []): Promise<{ lastInsertId: number; rowsAffected: number }> {
    const db = await getDb();
    const result = await db.execute(sql, params);
    return { lastInsertId: result.lastInsertId ?? 0, rowsAffected: result.rowsAffected };
  },
};

export async function closeTauriDatabase(): Promise<void> {
  if (dbInstance) {
    await dbInstance.close();
    dbInstance = null;
    console.log('Database connection closed');
  }
}
