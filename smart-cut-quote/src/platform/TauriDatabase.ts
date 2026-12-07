import Database from '@tauri-apps/plugin-sql';
import type { IDatabase } from '@smart-cut/core/interfaces';

const DB_NAME = 'sqlite:smart_cut_quote.db';
let dbInstance: Database | null = null;
let dbLoadPromise: Promise<Database> | null = null;

let inFlightOps = 0;
let idleWaiters: Array<() => void> = [];
let exclusiveQueue: Promise<void> = Promise.resolve();
let activeGatePromise: Promise<void> | null = null;

let inTransactionDepth = 0;
let txHasChanges = false;
const mutationListeners = new Set<() => void>();

function notifyMutations(): void {
  for (const listener of mutationListeners) {
    try {
      listener();
    } catch {
      // Isolate observer errors from SQLite queries
    }
  }
}

export function subscribeTauriDbMutations(listener: () => void): () => void {
  mutationListeners.add(listener);
  return () => {
    mutationListeners.delete(listener);
  };
}

export function notifyTauriExternalFileMutation(): void {
  notifyMutations();
}

async function waitForGate(): Promise<void> {
  while (activeGatePromise) {
    await activeGatePromise;
  }
}

function enterOp(): void {
  inFlightOps += 1;
}

function leaveOp(): void {
  inFlightOps = Math.max(0, inFlightOps - 1);
  if (inFlightOps === 0 && idleWaiters.length > 0) {
    const waiters = idleWaiters;
    idleWaiters = [];
    for (const resolve of waiters) {
      resolve();
    }
  }
}

async function getDb(): Promise<Database> {
  if (dbInstance) {
    return dbInstance;
  }
  if (!dbLoadPromise) {
    dbLoadPromise = Database.load(DB_NAME)
      .then((loaded) => {
        dbInstance = loaded;
        return loaded;
      })
      .finally(() => {
        dbLoadPromise = null;
      });
  }
  return dbLoadPromise;
}

export const tauriDatabase: IDatabase = {
  async query<T>(sql: string, params: unknown[] = []): Promise<T[]> {
    await waitForGate();
    enterOp();
    try {
      const db = await getDb();
      return await db.select<T[]>(sql, params);
    } finally {
      leaveOp();
    }
  },

  async execute(
    sql: string,
    params: unknown[] = [],
  ): Promise<{ lastInsertId: number; rowsAffected: number }> {
    await waitForGate();
    enterOp();
    try {
      const db = await getDb();
      const upper = sql.trim().toUpperCase();

      if (upper.startsWith('BEGIN')) {
        if (inTransactionDepth === 0) {
          txHasChanges = false;
        }
        inTransactionDepth += 1;
        const res = await db.execute(sql, params);
        return { lastInsertId: res.lastInsertId ?? 0, rowsAffected: res.rowsAffected };
      }

      if (upper === 'COMMIT' || upper === 'END TRANSACTION') {
        inTransactionDepth = Math.max(0, inTransactionDepth - 1);
        const res = await db.execute(sql, params);
        if (inTransactionDepth === 0 && txHasChanges) {
          txHasChanges = false;
          notifyMutations();
        }
        return { lastInsertId: res.lastInsertId ?? 0, rowsAffected: res.rowsAffected };
      }

      if (upper === 'ROLLBACK') {
        inTransactionDepth = Math.max(0, inTransactionDepth - 1);
        if (inTransactionDepth === 0) {
          txHasChanges = false;
        }
        const res = await db.execute(sql, params);
        return { lastInsertId: res.lastInsertId ?? 0, rowsAffected: res.rowsAffected };
      }

      const result = await db.execute(sql, params);
      const rowsAffected = result.rowsAffected ?? 0;

      const isReadOnlyOrPragma = /^(PRAGMA|SELECT|EXPLAIN|ANALYZE|VACUUM)\b/i.test(upper);
      if (!isReadOnlyOrPragma) {
        const isPureDml = /^(INSERT|UPDATE|DELETE|REPLACE)\b/i.test(upper);
        const didMutate = isPureDml ? rowsAffected > 0 : true;
        if (didMutate) {
          if (inTransactionDepth > 0) {
            txHasChanges = true;
          } else {
            notifyMutations();
          }
        }
      }

      return { lastInsertId: result.lastInsertId ?? 0, rowsAffected };
    } finally {
      leaveOp();
    }
  },
};

export async function closeTauriDatabase(): Promise<void> {
  if (dbLoadPromise) {
    try {
      await dbLoadPromise;
    } catch {
      // Ignore failed load
    }
  }
  if (dbInstance) {
    try {
      await dbInstance.close();
    } finally {
      dbInstance = null;
      inTransactionDepth = 0;
      txHasChanges = false;
    }
  }
}

/**
 * Serialize exclusive database replacement operations (Cloud Sync Pull & 1-Click Restore):
 * 1. Queues any new `tauriDatabase.query`/`execute` calls in memory without failing.
 * 2. Waits for all currently in-flight queries to finish cleanly.
 * 3. Runs `PRAGMA wal_checkpoint(TRUNCATE)` and closes the JS SQLite pool handle.
 * 4. Executes `fn()` while `smart_cut_quote.db` is unlocked, then resumes queued queries.
 */
export function withExclusiveTauriDbAccess<T>(fn: () => Promise<T>): Promise<T> {
  const run = exclusiveQueue.then(async () => {
    let releaseGate!: () => void;
    activeGatePromise = new Promise<void>((resolve) => {
      releaseGate = resolve;
    });

    try {
      if (inFlightOps > 0) {
        await new Promise<void>((resolve) => {
          idleWaiters.push(resolve);
        });
      }

      if (dbInstance) {
        try {
          await dbInstance.execute('PRAGMA wal_checkpoint(TRUNCATE)');
        } catch {
          // Non-fatal if journal_mode != WAL
        }
      }
      await closeTauriDatabase();

      return await fn();
    } finally {
      activeGatePromise = null;
      releaseGate();
    }
  });

  exclusiveQueue = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}
