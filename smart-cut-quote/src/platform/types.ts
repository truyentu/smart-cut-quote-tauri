import type { IDatabase, IFileService } from '@smart-cut/core/interfaces';
import type { StepUnfoldManifest, StepUnfoldRequest } from '@smart-cut/core/types';
import type { LicenseConfig, LicenseState } from '../services/licenseService';
import type {
  BackupResult,
  BackupValidationResult,
  DatabaseInfo,
  RestoreResult,
} from '../services/databaseBackupService';

export type PlatformMode = 'tauri' | 'web';

export interface FileFilterSpec {
  name: string;
  extensions: string[];
}

export interface IExtendedFileService extends IFileService {
  readBinaryFile(path: string): Promise<Uint8Array>;
  writeBinaryFile(path: string, data: Uint8Array): Promise<void>;
  ingestTextFile(fileName: string, content: string): Promise<string>;
  ingestBinaryFile(fileName: string, data: Uint8Array): Promise<string>;
  putSilentEntry?(path: string, bytes: Uint8Array): Promise<void>;
  createCadPartCopy(requestId: string, content: string): Promise<{ path: string; content: string }>;
  createCadSelectedCopy(sourcePath: string, requestId: string, content: string): Promise<{ path: string; content: string }>;
  replaceCadFile(path: string, requestId: string, content: string): Promise<{ path: string; content: string }>;
}

export interface IDialogService {
  openFiles(options: {
    multiple?: boolean;
    directory?: boolean;
    filters?: FileFilterSpec[];
    title?: string;
  }): Promise<string[] | null>;
  pickRawFile?(options?: {
    filters?: FileFilterSpec[];
  }): Promise<{ name: string; bytes: Uint8Array } | null>;
  pickBrowserFiles?(options?: {
    multiple?: boolean;
    filters?: FileFilterSpec[];
  }): Promise<File[] | null>;
  pickSaveTargetPath(options: {
    defaultPath: string;
    filters?: FileFilterSpec[];
    title?: string;
  }): Promise<string | null>;
  saveTextOutput(options: {
    defaultFileName: string;
    content: string;
    mimeType?: string;
    filters?: FileFilterSpec[];
    title?: string;
  }): Promise<string | null>;
  saveBinaryOutput(options: {
    defaultFileName: string;
    data: Uint8Array;
    mimeType: string;
    filters?: FileFilterSpec[];
    title?: string;
    openPreviewInBrowser?: boolean;
  }): Promise<string | null>;
}

export interface DwgConversionAdapterResult {
  dxfPath: string;
  inputBytes: number;
  outputBytes: number;
  elapsedMs: number;
}

export interface IComputeService {
  isDwgConversionAvailable(): Promise<boolean>;
  convertDwgPathToDxf(
    dwgPath: string,
    options?: { targetVersion?: string; audit?: boolean },
  ): Promise<DwgConversionAdapterResult>;
  isStepUnfoldAvailable(): Promise<boolean>;
  unfoldStepAssembly(request: StepUnfoldRequest): Promise<StepUnfoldManifest>;
  runNestingIntegrated<TInput extends Record<string, unknown>, TOutput>(input: TInput): Promise<TOutput>;
  cancelActiveNesting(): void;
}

export interface ILicenseAdapter {
  getState(): Promise<LicenseState>;
  getConfig(): Promise<LicenseConfig>;
  activate(key: string): Promise<LicenseState>;
  recheck(): Promise<LicenseState>;
  deactivate(): Promise<LicenseState>;
}

export interface IBackupAdapter {
  getDatabaseInfo(): Promise<DatabaseInfo>;
  backupWithDialog(): Promise<BackupResult | null>;
  pickAndValidateBackupFile(): Promise<{ filePath: string; validation: BackupValidationResult } | null>;
  executeDatabaseRestore(sourcePath: string): Promise<RestoreResult>;
}

export interface IAppPlatform {
  readonly mode: PlatformMode;
  readonly database: IDatabase;
  readonly files: IExtendedFileService;
  readonly dialogs: IDialogService;
  readonly compute: IComputeService;
  readonly license: ILicenseAdapter;
  readonly backup: IBackupAdapter;
  subscribeNativeFileDrop(
    onPathsDropped: (paths: string[]) => void,
    onDragState?: (hovering: boolean) => void,
  ): () => void;
  takePendingRustCrash(): Promise<unknown | null>;
  submitFeedbackReport(payload: unknown): Promise<unknown>;
  submitCrashReport(payload: unknown): Promise<void>;
}
