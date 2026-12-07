import { invoke } from '@tauri-apps/api/core';
import type { StepUnfoldManifest, StepUnfoldRequest } from '@smart-cut/core/types';
import { open, save } from '@tauri-apps/plugin-dialog';
import { readTextFile, writeFile, writeTextFile } from '@tauri-apps/plugin-fs';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { execute, updateAppSettings } from '../../services/database';
import type {
  BackupResult,
  BackupValidationResult,
  DatabaseInfo,
  RestoreResult,
} from '../../services/databaseBackupService';
import type { LicenseConfig, LicenseState } from '../../services/licenseService';
import { useQuoteStore } from '../../stores/quoteStore';
import {
  notifyTauriExternalFileMutation,
  subscribeTauriDbMutations,
  tauriDatabase,
  withExclusiveTauriDbAccess,
} from '../TauriDatabase';
import type {
  DwgConversionAdapterResult,
  FileFilterSpec,
  IAppPlatform,
  IBackupAdapter,
  IComputeService,
  IDialogService,
  IExtendedFileService,
  ILicenseAdapter,
} from '../types';
import {
  loadStoredSaasSession,
  setSaasJsonTransport,
} from '../web/saasApiClient';
import {
  DesktopCloudSyncManager,
  createDefaultTauriSyncBackend,
} from './DesktopCloudSyncManager';

let activeDesktopCloudSyncManager: DesktopCloudSyncManager | null = null;

export function getDesktopCloudSyncManager(): DesktopCloudSyncManager | null {
  return activeDesktopCloudSyncManager;
}

export function setDesktopCloudSyncManagerForTests(
  mgr: DesktopCloudSyncManager | null,
): void {
  activeDesktopCloudSyncManager = mgr;
}

function isDxfPath(path: string): boolean {
  return /\.dxf$/i.test(path.trim());
}

async function resolveDesktopPath(rawPath: string): Promise<string> {
  const trimmed = rawPath.trim();
  if (!trimmed.startsWith('vfs://workspace/')) {
    return trimmed;
  }
  const session = loadStoredSaasSession();
  return invoke<string>('resolve_or_materialize_vfs_path', {
    path: trimmed,
    token: session?.accessToken ?? null,
  });
}

const tauriExtendedFiles: IExtendedFileService = {
  async readTextFile(path: string): Promise<string> {
    const resolved = await resolveDesktopPath(path);
    if (isDxfPath(resolved)) {
      const ipcContent = await invoke<string>('read_dxf_file', { path: resolved });
      if (typeof ipcContent === 'string') {
        return ipcContent;
      }
    }
    return readTextFile(resolved);
  },

  async writeTextFile(path: string, content: string): Promise<void> {
    const resolved = await resolveDesktopPath(path);
    if (isDxfPath(resolved)) {
      await invoke<void>('write_dxf_file', { path: resolved, content });
    } else {
      await writeTextFile(resolved, content);
    }
    notifyTauriExternalFileMutation();
  },

  async readBinaryFile(path: string): Promise<Uint8Array> {
    const resolved = await resolveDesktopPath(path);
    if (/\.(glb|step|stp)$/i.test(resolved)) {
      const raw3d = await invoke<number[] | Uint8Array>('read_step_or_glb_bytes', {
        path: resolved,
      });
      return raw3d instanceof Uint8Array ? raw3d : new Uint8Array(raw3d);
    }
    const raw = await invoke<number[] | Uint8Array>('read_image_bytes', { path: resolved });
    return raw instanceof Uint8Array ? raw : new Uint8Array(raw);
  },

  async writeBinaryFile(path: string, data: Uint8Array): Promise<void> {
    const resolved = await resolveDesktopPath(path);
    await writeFile(resolved, data);
    notifyTauriExternalFileMutation();
  },

  async ingestTextFile(_fileName: string, content: string): Promise<string> {
    const res = await invoke<{ path: string; content: string }>('create_cad_part_copy', {
      requestId: crypto.randomUUID(),
      content,
    });
    return res.path;
  },

  async ingestBinaryFile(fileName: string): Promise<string> {
    return fileName;
  },

  createCadPartCopy: (requestId: string, content: string) =>
    invoke<{ path: string; content: string }>('create_cad_part_copy', { requestId, content }),

  async createCadSelectedCopy(
    sourcePath: string,
    requestId: string,
    content: string,
  ): Promise<{ path: string; content: string }> {
    const resolved = await resolveDesktopPath(sourcePath);
    return invoke<{ path: string; content: string }>('create_cad_selected_copy', {
      path: resolved,
      requestId,
      content,
    });
  },

  async replaceCadFile(
    path: string,
    requestId: string,
    content: string,
  ): Promise<{ path: string; content: string }> {
    const resolved = await resolveDesktopPath(path);
    const out = await invoke<{ path: string; content: string }>('replace_cad_file', {
      path: resolved,
      requestId,
      content,
    });
    notifyTauriExternalFileMutation();
    return out;
  },
};

const tauriDialogs: IDialogService = {
  async openFiles(options: {
    multiple?: boolean;
    directory?: boolean;
    filters?: FileFilterSpec[];
    title?: string;
  }): Promise<string[] | null> {
    const selected = await open({
      multiple: Boolean(options.multiple),
      directory: Boolean(options.directory),
      filters: options.filters,
      ...(options.title ? { title: options.title } : {}),
    });
    if (!selected) return null;
    return Array.isArray(selected) ? selected : [selected];
  },

  async pickSaveTargetPath(options: {
    defaultPath: string;
    filters?: FileFilterSpec[];
    title?: string;
  }): Promise<string | null> {
    return save({
      title: options.title,
      filters: options.filters,
      defaultPath: options.defaultPath,
    });
  },

  async saveTextOutput(options: {
    defaultFileName: string;
    content: string;
    filters?: FileFilterSpec[];
    title?: string;
  }): Promise<string | null> {
    const targetPath = await save({
      title: options.title,
      defaultPath: options.defaultFileName,
      filters: options.filters,
    });
    if (!targetPath) return null;
    if (isDxfPath(targetPath)) {
      await invoke('write_dxf_file', { path: targetPath, content: options.content });
    } else {
      await writeTextFile(targetPath, options.content);
    }
    return targetPath;
  },

  async saveBinaryOutput(options: {
    defaultFileName: string;
    data: Uint8Array;
    filters?: FileFilterSpec[];
    title?: string;
  }): Promise<string | null> {
    const targetPath = await save({
      title: options.title,
      defaultPath: options.defaultFileName,
      filters: options.filters,
    });
    if (!targetPath) return null;
    await writeFile(targetPath, options.data);
    return targetPath;
  },
};

const tauriCompute: IComputeService = {
  async isDwgConversionAvailable(): Promise<boolean> {
    try {
      return await invoke<boolean>('is_dwg_conversion_available');
    } catch {
      return false;
    }
  },

  async convertDwgPathToDxf(
    dwgPath: string,
    options?: { targetVersion?: string; audit?: boolean },
  ): Promise<DwgConversionAdapterResult> {
    const resolved = await resolveDesktopPath(dwgPath);
    const result = await invoke<{
      success: boolean;
      dxfPath: string | null;
      inputBytes: number | null;
      outputBytes: number | null;
      elapsedMs: number | null;
      error: string | null;
    }>('convert_dwg_to_dxf', {
      path: resolved,
      options: {
        targetVersion: options?.targetVersion,
        audit: options?.audit,
      },
    });
    if (!result.success || !result.dxfPath) {
      throw new Error(result.error || 'DWG conversion failed');
    }
    return {
      dxfPath: result.dxfPath,
      inputBytes: result.inputBytes ?? 0,
      outputBytes: result.outputBytes ?? 0,
      elapsedMs: result.elapsedMs ?? 0,
    };
  },

  async isStepUnfoldAvailable(): Promise<boolean> {
    try {
      return await invoke<boolean>('is_step_unfold_available');
    } catch {
      return false;
    }
  },

  async unfoldStepAssembly(request: StepUnfoldRequest): Promise<StepUnfoldManifest> {
    const resolvedStepPath = await resolveDesktopPath(request.stepFilePath);
    return invoke<StepUnfoldManifest>('unfold_step_assembly', {
      request: {
        ...request,
        stepFilePath: resolvedStepPath,
      },
    });
  },

  runNestingIntegrated<TInput extends Record<string, unknown>, TOutput>(
    input: TInput,
  ): Promise<TOutput> {
    return invoke<TOutput>('run_nesting_integrated', { input });
  },

  cancelActiveNesting(): void {
    // Native desktop nesting terminates via time_limit / early termination
  },
};

const tauriLicense: ILicenseAdapter = {
  getState: () => invoke<LicenseState>('license_state'),
  getConfig: () => invoke<LicenseConfig>('license_config'),
  activate: (key: string) => invoke<LicenseState>('license_activate', { key: key.trim() }),
  recheck: () => invoke<LicenseState>('license_recheck'),
  deactivate: () => invoke<LicenseState>('license_deactivate'),
};

const tauriBackup: IBackupAdapter = {
  getDatabaseInfo: () => invoke<DatabaseInfo>('get_database_info'),

  async backupWithDialog(): Promise<BackupResult | null> {
    const now = new Date();
    const stamp = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
    ].join('-');
    const hhmm = `${String(now.getHours()).padStart(2, '0')}${String(now.getMinutes()).padStart(2, '0')}`;

    const destinationPath = await save({
      title: 'Chọn nơi lưu bản sao lưu dữ liệu SmartCut',
      defaultPath: `SmartCut_Backup_${stamp}_${hhmm}.db`,
      filters: [{ name: 'SmartCut Database Backup', extensions: ['db'] }],
    });
    if (!destinationPath) return null;

    try {
      await execute('PRAGMA wal_checkpoint(TRUNCATE)');
    } catch {
      // Non-fatal if journal_mode != WAL
    }

    const result = await invoke<BackupResult>('backup_database_file', { destinationPath });
    try {
      await updateAppSettings({ last_backup_at: new Date().toISOString() });
    } catch {
      // Non-fatal
    }
    return result;
  },

  async pickAndValidateBackupFile(): Promise<{
    filePath: string;
    validation: BackupValidationResult;
  } | null> {
    const selected = await open({
      title: 'Chọn file sao lưu dữ liệu SmartCut (.db)',
      multiple: false,
      filters: [{ name: 'SmartCut Database Backup', extensions: ['db', 'bak'] }],
    });
    if (!selected || Array.isArray(selected)) return null;
    const validation = await invoke<BackupValidationResult>('validate_backup_file', {
      sourcePath: selected,
    });
    return { filePath: selected, validation };
  },

  async executeDatabaseRestore(sourcePath: string): Promise<RestoreResult> {
    const activeSession = loadStoredSaasSession();
    const result = await withExclusiveTauriDbAccess(() =>
      invoke<RestoreResult>('restore_database_snapshot_atomic', {
        sourcePath,
        token: activeSession?.accessToken ?? null,
      }),
    );
    try {
      const store = useQuoteStore.getState();
      store.resetQuote();
      await store.loadAllSavedQuotes();
    } catch {
      // Ignore when quoteStore is mocked in isolated tests
    }
    if (
      activeSession &&
      (activeSession.me.license.status === 'Active' ||
        activeSession.me.license.status === 'Trial')
    ) {
      await activeDesktopCloudSyncManager?.syncAfterLocalRestore();
    }
    return result;
  },
};

export function createTauriPlatform(): IAppPlatform {
  const inNativeWebview =
    typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

  if (inNativeWebview) {
    setSaasJsonTransport((endpoint, method, token, bodyJson) =>
      invoke<{ status: number; body: string }>('saas_api_json', {
        endpoint,
        method,
        token: token ?? null,
        bodyJson: bodyJson ?? null,
      }),
    );
  }

  if (activeDesktopCloudSyncManager) {
    activeDesktopCloudSyncManager.dispose();
    activeDesktopCloudSyncManager = null;
  }

  const syncMgr = new DesktopCloudSyncManager(
    tauriDatabase,
    createDefaultTauriSyncBackend(withExclusiveTauriDbAccess),
    subscribeTauriDbMutations,
    {
      debounceMs: 2000,
      onRemoteDataApplied: async (opts) => {
        try {
          const store = useQuoteStore.getState();
          const hasActiveDraft =
            store.files.length > 0 || store.client !== null || store.currentQuoteId !== null;
          if (opts?.resetDraft || !hasActiveDraft) {
            store.resetQuote();
          }
          await store.loadAllSavedQuotes();
        } catch {
          // Ignore when quoteStore is mocked in isolated tests
        }
      },
    },
  );
  activeDesktopCloudSyncManager = syncMgr;

  if (inNativeWebview && loadStoredSaasSession()) {
    void syncMgr.initializeFromStoredSession();
  }

  return {
    mode: 'tauri',
    database: tauriDatabase,
    files: tauriExtendedFiles,
    dialogs: tauriDialogs,
    compute: tauriCompute,
    license: tauriLicense,
    backup: tauriBackup,
    subscribeNativeFileDrop(onPathsDropped, onDragState) {
      let unlisten: (() => void) | undefined;
      let cancelled = false;
      void getCurrentWebview()
        .onDragDropEvent((event) => {
          if (cancelled) return;
          if (event.payload.type === 'enter' || event.payload.type === 'over') {
            onDragState?.(true);
          } else if (event.payload.type === 'leave') {
            onDragState?.(false);
          } else if (event.payload.type === 'drop') {
            onDragState?.(false);
            if (event.payload.paths?.length > 0) {
              onPathsDropped(event.payload.paths);
            }
          }
        })
        .then((fn) => {
          if (cancelled) {
            fn();
          } else {
            unlisten = fn;
          }
        })
        .catch(() => {
          // Ignore when running outside Tauri webview in tests
        });

      return () => {
        cancelled = true;
        unlisten?.();
      };
    },
    takePendingRustCrash: () => invoke('take_pending_rust_crash'),
    submitFeedbackReport: (payload: unknown) => invoke('submit_feedback_report', { payload }),
    submitCrashReport: async (payload: unknown) => {
      await invoke('submit_crash_report', { payload });
    },
  };
}
