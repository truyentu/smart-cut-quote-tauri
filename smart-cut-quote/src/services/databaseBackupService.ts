/**
 * Database 1-Click Backup & Restore Service (Cross-Platform: Tauri Desktop + Web SQLite WASM)
 */

import { getAppPlatform } from '../platform';

export interface DatabaseInfo {
  path: string;
  exists: boolean;
  sizeBytes: number;
  modifiedAt: string | null;
}

export interface BackupResult {
  destinationPath: string;
  sizeBytes: number;
  sha256: string;
}

export interface BackupValidationResult {
  valid: boolean;
  sizeBytes: number;
  sha256: string;
  error: string | null;
}

export interface RestoreResult {
  restoredFrom: string;
  safetyBackupPath: string;
  sizeBytes: number;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Determine whether the user should be gently reminded to back up their workshop database.
 */
export function isBackupOverdue(
  lastBackupAt?: string | null,
  thresholdDays: number = 14,
  nowMs: number = Date.now(),
): boolean {
  if (!lastBackupAt || !lastBackupAt.trim()) return true;
  const parsed = Date.parse(lastBackupAt);
  if (!Number.isFinite(parsed)) return true;
  const ageMs = nowMs - parsed;
  return ageMs > thresholdDays * 24 * 60 * 60 * 1000;
}

export async function getDatabaseInfo(): Promise<DatabaseInfo> {
  return getAppPlatform().backup.getDatabaseInfo();
}

export async function backupDatabaseWithDialog(): Promise<BackupResult | null> {
  return getAppPlatform().backup.backupWithDialog();
}

export async function pickAndValidateBackupFile(): Promise<{
  filePath: string;
  validation: BackupValidationResult;
} | null> {
  return getAppPlatform().backup.pickAndValidateBackupFile();
}

export async function executeDatabaseRestore(sourcePath: string): Promise<RestoreResult> {
  return getAppPlatform().backup.executeDatabaseRestore(sourcePath);
}
