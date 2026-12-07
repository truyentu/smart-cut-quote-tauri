import { updateAppSettings } from '../../services/database';
import type {
  BackupResult,
  BackupValidationResult,
  DatabaseInfo,
  RestoreResult,
} from '../../services/databaseBackupService';
import { useQuoteStore } from '../../stores/quoteStore';
import { clearCadWorkspaceForTenantReset } from '../../components/mini-cad/workspaceSession';
import type { IAppPlatform, IBackupAdapter } from '../types';
import { CloudSyncManager } from './CloudSyncManager';
import { WebComputeService } from './WebComputeService';
import { WebDialogService } from './WebDialogService';
import { WebFileService } from './WebFileService';
import { WebLicenseService } from './WebLicenseService';
import { createWebSqliteDatabase, type WebSqliteDatabaseInstance } from './WebSqliteDatabase';
import {
  createWorkshopBackupZip,
  parseWorkshopBackupPayload,
  type ParsedWorkshopBackup,
} from '../../services/workshopBackupBundle';
import { loadStoredSaasSession, resolveSaasApiBaseUrl } from './saasApiClient';

let activeCloudSyncManager: CloudSyncManager | null = null;

export function getWebCloudSyncManager(): CloudSyncManager | null {
  return activeCloudSyncManager;
}

export function setWebCloudSyncManagerForTests(mgr: CloudSyncManager | null): void {
  activeCloudSyncManager = mgr;
}

export async function createWebPlatform(options?: {
  disableIndexedDb?: boolean;
  locateSqlWasm?: (file: string) => string;
  syncDebounceMs?: number;
  skipAutoSessionInit?: boolean;
}): Promise<IAppPlatform> {
  if (activeCloudSyncManager) {
    activeCloudSyncManager.dispose();
    activeCloudSyncManager = null;
  }

  const files = new WebFileService({ disableIndexedDb: options?.disableIndexedDb });
  const dialogs = new WebDialogService(files);
  const compute = new WebComputeService(files);
  const db: WebSqliteDatabaseInstance = await createWebSqliteDatabase({
    disableIndexedDb: options?.disableIndexedDb,
    locateFile: options?.locateSqlWasm,
  });

  const syncManager = new CloudSyncManager(db, files, {
    debounceMs: options?.syncDebounceMs ?? 2000,
    onRemoteDataApplied: async (opts) => {
      try {
        const store = useQuoteStore.getState();
        const hasActiveDraft =
          store.files.length > 0 || store.client !== null || store.currentQuoteId !== null;
        if (opts?.resetDraft === true) {
          store.resetQuote();
          clearCadWorkspaceForTenantReset();
        } else if (opts?.resetDraft === undefined && !hasActiveDraft) {
          store.resetQuote();
        }
        await store.loadAllSavedQuotes();
      } catch {
        // Ignore when quoteStore is mocked in isolated tests
      }
    },
    onAuthInvalidated: () => {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('smartcut-saas-auth-invalidated'));
      }
    },
  });
  activeCloudSyncManager = syncManager;

  const license = new WebLicenseService(syncManager);

  if (!options?.skipAutoSessionInit) {
    void syncManager.initializeFromStoredSession();
  }

  let stagedRestoreBackup: { path: string; parsed: ParsedWorkshopBackup; rawSizeBytes: number } | null = null;

  const backup: IBackupAdapter = {
    async getDatabaseInfo(): Promise<DatabaseInfo> {
      const bytes = db.exportBytes();
      return {
        path: 'IndexedDB://smartcut_sqlite_v1/primary_workspace_db',
        exists: true,
        sizeBytes: bytes.byteLength,
        modifiedAt: new Date().toISOString(),
      };
    },

    async backupWithDialog(): Promise<BackupResult | null> {
      await db.flushPersistence();
      const dbBytes = db.exportBytes();
      const vfsEntries = await files.listStoredEntries();
      const { zipBytes, zipSha256 } = await createWorkshopBackupZip(dbBytes, vfsEntries);

      const now = new Date();
      const stamp = [
        now.getFullYear(),
        String(now.getMonth() + 1).padStart(2, '0'),
        String(now.getDate()).padStart(2, '0'),
      ].join('-');
      const hhmm = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;
      const fileName = `SmartCut_Backup_${stamp}_${hhmm}.smartcut.zip`;

      const saved = await dialogs.saveBinaryOutput({
        defaultFileName: fileName,
        data: zipBytes,
        mimeType: 'application/zip',
      });
      if (!saved) return null;

      try {
        await updateAppSettings({ last_backup_at: new Date().toISOString() });
      } catch {
        // Non-fatal
      }

      return {
        destinationPath: saved,
        sizeBytes: zipBytes.byteLength,
        sha256: zipSha256,
      };
    },

    async pickAndValidateBackupFile(): Promise<{
      filePath: string;
      validation: BackupValidationResult;
    } | null> {
      const picked = await dialogs.pickRawFile({
        filters: [
          { name: 'SmartCut Backup (.smartcut.zip / .db)', extensions: ['zip', 'db', 'bak', 'sqlite'] },
        ],
      });
      if (!picked) return null;
      const safeLeaf = picked.name.replace(/[^a-zA-Z0-9._-]/g, '_') || 'backup.smartcut.zip';
      const sourcePath = `staged-backup://${crypto.randomUUID()}/${safeLeaf}`;
      try {
        const parsed = await parseWorkshopBackupPayload(picked.bytes);
        stagedRestoreBackup = {
          path: sourcePath,
          parsed,
          rawSizeBytes: picked.bytes.byteLength,
        };
        return {
          filePath: sourcePath,
          validation: {
            valid: true,
            sizeBytes: picked.bytes.byteLength,
            sha256: parsed.dbSha256,
            error: null,
          },
        };
      } catch (err) {
        stagedRestoreBackup = null;
        return {
          filePath: sourcePath,
          validation: {
            valid: false,
            sizeBytes: 0,
            sha256: '',
            error: err instanceof Error ? err.message : String(err),
          },
        };
      }
    },

    async executeDatabaseRestore(sourcePath: string): Promise<RestoreResult> {
      let parsed: ParsedWorkshopBackup;
      let rawSizeBytes: number;
      if (stagedRestoreBackup && stagedRestoreBackup.path === sourcePath) {
        parsed = stagedRestoreBackup.parsed;
        rawSizeBytes = stagedRestoreBackup.rawSizeBytes;
        stagedRestoreBackup = null;
      } else {
        const bytes = await files.readBinaryFile(sourcePath);
        await files.deleteSilentEntry(sourcePath);
        parsed = await parseWorkshopBackupPayload(bytes);
        rawSizeBytes = bytes.byteLength;
      }

      await db.replaceDatabaseBytes(parsed.dbBytes);
      if (parsed.vfsFiles.length > 0) {
        for (const vf of parsed.vfsFiles) {
          await files.putSilentEntry(vf.vfsPath, vf.bytes);
        }
      }
      try {
        const store = useQuoteStore.getState();
        store.resetQuote();
        await store.loadAllSavedQuotes();
      } catch {
        // Ignore when quoteStore is mocked in isolated tests
      }

      return {
        restoredFrom: sourcePath,
        safetyBackupPath: 'IndexedDB://smartcut_sqlite_v1/primary_workspace_db',
        sizeBytes: rawSizeBytes,
      };
    },
  };

  return {
    mode: 'web',
    database: db,
    files,
    dialogs,
    compute,
    license,
    backup,
    subscribeNativeFileDrop() {
      return () => {};
    },
    async takePendingRustCrash() {
      return null;
    },
    async submitFeedbackReport(payload: unknown) {
      const baseUrl = resolveSaasApiBaseUrl();
      const session = loadStoredSaasSession();
      const bodyObj =
        payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
      const enriched = session
        ? {
            ...bodyObj,
            license_key: bodyObj.license_key || session.me.license.key,
            customer_email:
              bodyObj.customer_email ||
              session.me.user.email ||
              session.me.user.phone_display ||
              session.me.user.phone ||
              '',
            customer_name: bodyObj.customer_name || session.me.user.company_name,
          }
        : bodyObj;
      const res = await fetch(`${baseUrl}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(enriched),
      });
      const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
      if (!res.ok) {
        throw new Error(
          typeof json.error === 'string' && json.error.trim()
            ? json.error
            : `Feedback HTTP ${res.status}`,
        );
      }
      return json;
    },
    async submitCrashReport(payload: unknown) {
      const baseUrl = resolveSaasApiBaseUrl();
      const session = loadStoredSaasSession();
      const bodyObj =
        payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
      const enriched = session
        ? {
            ...bodyObj,
            license_key: bodyObj.license_key || session.me.license.key,
          }
        : bodyObj;
      const res = await fetch(`${baseUrl}/crash`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(enriched),
      });
      if (!res.ok) {
        throw new Error(`Crash HTTP ${res.status}`);
      }
    },
  };
}
