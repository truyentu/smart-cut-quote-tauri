import initSqlJs, { type Database as SqlJsDatabase, type SqlValue } from 'sql.js';
import type { IDatabase } from '@smart-cut/core/interfaces';

import mig001 from '../../../src-tauri/migrations/001_initial_schema.sql?raw';
import mig002 from '../../../src-tauri/migrations/002_simplify_operations.sql?raw';
import mig003 from '../../../src-tauri/migrations/003_add_material_pricing.sql?raw';
import mig004 from '../../../src-tauri/migrations/004_add_nesting_settings.sql?raw';
import mig005 from '../../../src-tauri/migrations/005_add_tasks.sql?raw';
import mig006 from '../../../src-tauri/migrations/006_add_production_tracking.sql?raw';
import mig012 from '../../../src-tauri/migrations/012_consolidated_revisions_tasks_settings.sql?raw';
import mig013 from '../../../src-tauri/migrations/013_vn_2026_defaults_and_bending_v2.sql?raw';
import mig014 from '../../../src-tauri/migrations/014_tasks_v3_workshop_ux.sql?raw';
import mig015 from '../../../src-tauri/migrations/015_mini_erp_workshop_v1.sql?raw';

const REGISTERED_MIGRATIONS: ReadonlyArray<{ version: number; name: string; sql: string }> = [
  { version: 1, name: '001_initial_schema.sql', sql: mig001 },
  { version: 2, name: '002_simplify_operations.sql', sql: mig002 },
  { version: 3, name: '003_add_material_pricing.sql', sql: mig003 },
  { version: 4, name: '004_add_nesting_settings.sql', sql: mig004 },
  { version: 5, name: '005_add_tasks.sql', sql: mig005 },
  { version: 6, name: '006_add_production_tracking.sql', sql: mig006 },
  { version: 7, name: '012_consolidated_revisions_tasks_settings.sql', sql: mig012 },
  { version: 8, name: '013_vn_2026_defaults_and_bending_v2.sql', sql: mig013 },
  { version: 9, name: '014_tasks_v3_workshop_ux.sql', sql: mig014 },
  { version: 10, name: '015_mini_erp_workshop_v1.sql', sql: mig015 },
];

const IDB_NAME = 'smartcut_sqlite_v1';
const IDB_STORE = 'snapshots';
const SNAPSHOT_KEY = 'primary_workspace_db';

export interface VfsManifestEntry {
  vfsPath: string;
  sha256: string;
  sizeBytes: number;
  updatedAt: number;
}

function normalizeParams(params: unknown[]): SqlValue[] {
  return params.map((v) => {
    if (v === undefined || v === null) return null;
    if (typeof v === 'boolean') return v ? 1 : 0;
    if (v instanceof Uint8Array) return v;
    if (typeof v === 'number' || typeof v === 'string') return v;
    return JSON.stringify(v);
  });
}

async function loadSnapshotFromIdb(): Promise<Uint8Array | null> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(IDB_STORE, 'readonly');
        const getReq = tx.objectStore(IDB_STORE).get(SNAPSHOT_KEY);
        getReq.onsuccess = () => {
          const val = getReq.result as Uint8Array | undefined;
          resolve(val ? new Uint8Array(val) : null);
        };
        getReq.onerror = () => resolve(null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function saveSnapshotToIdb(bytes: Uint8Array): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction(IDB_STORE, 'readwrite');
        tx.objectStore(IDB_STORE).put(bytes, SNAPSHOT_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      };
      req.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function applyRegisteredMigrations(db: SqlJsDatabase): void {
  db.run('PRAGMA foreign_keys = ON;');
  db.run(`
    CREATE TABLE IF NOT EXISTS _scq_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT DEFAULT CURRENT_TIMESTAMP
    );
  `);
  db.run(`
    CREATE TABLE IF NOT EXISTS _scq_vfs_manifest (
      vfs_path TEXT PRIMARY KEY,
      sha256 TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `);

  const hasSqlxTable = db.exec(
    "SELECT name FROM sqlite_master WHERE type='table' AND name='_sqlx_migrations'",
  );
  const appliedVersions = new Set<number>();

  if (hasSqlxTable.length > 0 && hasSqlxTable[0].values.length > 0) {
    const sqlxRows = db.exec('SELECT version FROM _sqlx_migrations WHERE success = 1');
    if (sqlxRows.length > 0) {
      for (const row of sqlxRows[0].values) {
        appliedVersions.add(Number(row[0]));
      }
    }
  }

  const webRows = db.exec('SELECT version FROM _scq_migrations');
  if (webRows.length > 0) {
    for (const row of webRows[0].values) {
      appliedVersions.add(Number(row[0]));
    }
  }

  for (const mig of REGISTERED_MIGRATIONS) {
    if (appliedVersions.has(mig.version)) continue;
    db.exec(mig.sql);
    db.run('INSERT OR IGNORE INTO _scq_migrations (version, name) VALUES (?, ?)', [
      mig.version,
      mig.name,
    ]);
  }
}

export interface WebSqliteDatabaseInstance extends IDatabase {
  exportBytes(): Uint8Array;
  replaceDatabaseBytes(bytes: Uint8Array, options?: { silent?: boolean }): Promise<void>;
  resetToFreshDatabaseSilent(): Promise<void>;
  flushPersistence(): Promise<void>;
  subscribeMutations(listener: () => void): () => void;
  upsertVfsManifestSilent(entries: VfsManifestEntry[]): Promise<void>;
  readVfsManifest(): VfsManifestEntry[];
}

export async function createWebSqliteDatabase(options?: {
  disableIndexedDb?: boolean;
  initialBytes?: Uint8Array | null;
  locateFile?: (file: string) => string;
  onMutation?: () => void;
}): Promise<WebSqliteDatabaseInstance> {
  const SQL = await initSqlJs({
    locateFile: options?.locateFile ?? ((file) => `/wasm/${file}`),
  });

  const persisted =
    options?.initialBytes !== undefined
      ? options.initialBytes
      : options?.disableIndexedDb
        ? null
        : await loadSnapshotFromIdb();

  let sqlDb = persisted ? new SQL.Database(persisted) : new SQL.Database();
  applyRegisteredMigrations(sqlDb);

  let inTransactionDepth = 0;
  let txHasChanges = false;
  let flushTimer: ReturnType<typeof setTimeout> | null = null;
  const mutationListeners = new Set<() => void>();
  if (options?.onMutation) {
    mutationListeners.add(options.onMutation);
  }

  const notifyMutations = () => {
    for (const listener of mutationListeners) {
      try {
        listener();
      } catch {
        // Isolate observer errors from SQLite operations
      }
    }
  };

  const persistNow = async () => {
    if (options?.disableIndexedDb) return;
    const bytes = sqlDb.export();
    await saveSnapshotToIdb(bytes);
  };

  const schedulePersist = () => {
    notifyMutations();
    if (options?.disableIndexedDb || inTransactionDepth > 0) return;
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => {
      void persistNow();
    }, 250);
  };

  if (!persisted && !options?.disableIndexedDb) {
    await persistNow();
  }

  return {
    async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
      const stmt = sqlDb.prepare(sql);
      try {
        if (params.length > 0) {
          stmt.bind(normalizeParams(params));
        }
        const rows: T[] = [];
        while (stmt.step()) {
          rows.push(stmt.getAsObject() as unknown as T);
        }
        return rows;
      } finally {
        stmt.free();
      }
    },

    async execute(
      sql: string,
      params: unknown[] = [],
    ): Promise<{ lastInsertId: number; rowsAffected: number }> {
      const upper = sql.trim().toUpperCase();
      if (upper.startsWith('BEGIN')) {
        if (inTransactionDepth === 0) {
          txHasChanges = false;
        }
        inTransactionDepth++;
        sqlDb.run(sql);
        return { lastInsertId: 0, rowsAffected: 0 };
      }
      if (upper === 'COMMIT' || upper === 'END TRANSACTION') {
        inTransactionDepth = Math.max(0, inTransactionDepth - 1);
        sqlDb.run(sql);
        if (inTransactionDepth === 0 && txHasChanges) {
          txHasChanges = false;
          schedulePersist();
        }
        return { lastInsertId: 0, rowsAffected: 0 };
      }
      if (upper === 'ROLLBACK') {
        inTransactionDepth = Math.max(0, inTransactionDepth - 1);
        if (inTransactionDepth === 0) {
          txHasChanges = false;
        }
        sqlDb.run(sql);
        return { lastInsertId: 0, rowsAffected: 0 };
      }

      if (params.length > 0) {
        sqlDb.run(sql, normalizeParams(params));
      } else {
        sqlDb.run(sql);
      }

      const rowsAffected = sqlDb.getRowsModified();
      const idRes = sqlDb.exec('SELECT last_insert_rowid()');
      const lastInsertId =
        idRes.length > 0 && idRes[0].values.length > 0 ? Number(idRes[0].values[0][0]) : 0;

      const isPureDml = /^(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(upper);
      const didMutate = isPureDml ? rowsAffected > 0 : true;
      if (didMutate) {
        if (inTransactionDepth > 0) {
          txHasChanges = true;
        } else {
          schedulePersist();
        }
      }
      return { lastInsertId, rowsAffected };
    },

    exportBytes(): Uint8Array {
      return sqlDb.export();
    },

    async replaceDatabaseBytes(
      bytes: Uint8Array,
      replaceOpts?: { silent?: boolean },
    ): Promise<void> {
      const candidate = new SQL.Database(bytes);
      const check = candidate.exec('PRAGMA integrity_check');
      const status = check[0]?.values?.[0]?.[0];
      if (status !== 'ok') {
        candidate.close();
        throw new Error(`File sao lưu SQLite không hợp lệ: ${String(status)}`);
      }
      applyRegisteredMigrations(candidate);
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      inTransactionDepth = 0;
      txHasChanges = false;
      sqlDb.close();
      sqlDb = candidate;
      await persistNow();
      if (!replaceOpts?.silent) {
        notifyMutations();
      }
    },

    async resetToFreshDatabaseSilent(): Promise<void> {
      const fresh = new SQL.Database();
      applyRegisteredMigrations(fresh);
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      inTransactionDepth = 0;
      txHasChanges = false;
      sqlDb.close();
      sqlDb = fresh;
      await persistNow();
    },

    async flushPersistence(): Promise<void> {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      await persistNow();
    },

    subscribeMutations(listener: () => void): () => void {
      mutationListeners.add(listener);
      return () => {
        mutationListeners.delete(listener);
      };
    },

    async upsertVfsManifestSilent(entries: VfsManifestEntry[]): Promise<void> {
      if (entries.length === 0) return;
      for (const entry of entries) {
        sqlDb.run(
          `INSERT INTO _scq_vfs_manifest (vfs_path, sha256, size_bytes, updated_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(vfs_path) DO UPDATE SET
             sha256 = excluded.sha256,
             size_bytes = excluded.size_bytes,
             updated_at = excluded.updated_at`,
          [entry.vfsPath, entry.sha256, entry.sizeBytes, entry.updatedAt],
        );
      }
      await persistNow();
    },

    readVfsManifest(): VfsManifestEntry[] {
      const hasTable = sqlDb.exec(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='_scq_vfs_manifest'",
      );
      if (hasTable.length === 0 || hasTable[0].values.length === 0) {
        return [];
      }
      const res = sqlDb.exec(
        'SELECT vfs_path, sha256, size_bytes, updated_at FROM _scq_vfs_manifest',
      );
      if (res.length === 0) return [];
      return res[0].values.map((row) => ({
        vfsPath: String(row[0]),
        sha256: String(row[1]),
        sizeBytes: Number(row[2]),
        updatedAt: Number(row[3]),
      }));
    },
  };
}
