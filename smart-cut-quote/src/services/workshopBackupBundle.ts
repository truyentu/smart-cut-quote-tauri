/**
 * Complete Local-First Workshop Backup Bundle (`.smartcut.zip`)
 *
 * Packs BOTH:
 * 1. `smart_cut_quote.db` (SQLite database with quotes, clients, pricing, remnants, settings)
 * 2. `vfs/*` (all referenced CAD `.dxf` / `.dwg` / logo images stored in browser IndexedDB VFS)
 * 3. `manifest.json` (format version + SHA-256 integrity checksums for every file)
 *
 * Backward-compatible: `parseWorkshopBackupPayload` accepts BOTH `.smartcut.zip` bundles AND
 * legacy standalone `.db` / `.bak` / `.sqlite` files seamlessly.
 */

import { buildZipArchive, extractZipArchive, type ZipInputEntry } from '../utils/zipArchive';
import { sha256Hex } from '../platform/web/gzipUtils';

export const WORKSHOP_BACKUP_FORMAT = 'smartcut-workshop-backup-v1';
const SQLITE_HEADER_ASCII = 'SQLite format 3\0';
const MAX_BACKUP_ZIP_UNCOMPRESSED_BYTES = 250 * 1024 * 1024; // 250 MB safety cap

export interface WorkshopBackupManifestVfsEntry {
  vfsPath: string;
  zipPath: string;
  sha256: string;
  sizeBytes: number;
}

export interface WorkshopBackupManifest {
  format: typeof WORKSHOP_BACKUP_FORMAT;
  createdAt: string;
  dbFile: string;
  dbSha256: string;
  dbSizeBytes: number;
  vfsEntries: WorkshopBackupManifestVfsEntry[];
}

export interface ParsedWorkshopBackup {
  kind: 'zip_bundle' | 'raw_sqlite';
  dbBytes: Uint8Array;
  dbSha256: string;
  vfsFiles: Array<{ vfsPath: string; bytes: Uint8Array; sha256: string }>;
  manifest?: WorkshopBackupManifest;
}

export function isZipMagic(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07) &&
    (bytes[3] === 0x04 || bytes[3] === 0x06 || bytes[3] === 0x08)
  );
}

export function isSqliteMagic(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 16) return false;
  const header = new TextDecoder('ascii').decode(bytes.subarray(0, 16));
  return header === SQLITE_HEADER_ASCII;
}

function shouldBundleVfsPath(vfsPath: string): boolean {
  if (!vfsPath.startsWith('vfs://')) return false;
  if (vfsPath.startsWith('vfs://temp-step/')) return false;
  if (/\.(db|bak|sqlite|step|stp|glb)$/i.test(vfsPath)) return false;
  return true;
}

function sanitizeZipLeaf(vfsPath: string, index: number): string {
  const leaf = vfsPath.split('/').pop() || `file_${index}.dxf`;
  const clean = leaf.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/^\.+/, '') || `file_${index}.dxf`;
  return `vfs/${String(index + 1).padStart(4, '0')}_${clean}`;
}

export async function createWorkshopBackupZip(
  dbBytes: Uint8Array,
  vfsEntries: ReadonlyArray<{ path: string; bytes: Uint8Array }>,
): Promise<{ zipBytes: Uint8Array; manifest: WorkshopBackupManifest; zipSha256: string }> {
  const dbSha256 = await sha256Hex(dbBytes);
  const entries: ZipInputEntry[] = [];
  const manifestVfs: WorkshopBackupManifestVfsEntry[] = [];

  let idx = 0;
  for (const item of vfsEntries) {
    if (!shouldBundleVfsPath(item.path) || item.bytes.byteLength === 0) continue;
    const sha = await sha256Hex(item.bytes);
    const zipPath = sanitizeZipLeaf(item.path, idx++);
    manifestVfs.push({
      vfsPath: item.path,
      zipPath,
      sha256: sha,
      sizeBytes: item.bytes.byteLength,
    });
    entries.push({
      fileName: zipPath,
      content: item.bytes,
    });
  }

  const manifest: WorkshopBackupManifest = {
    format: WORKSHOP_BACKUP_FORMAT,
    createdAt: new Date().toISOString(),
    dbFile: 'smart_cut_quote.db',
    dbSha256,
    dbSizeBytes: dbBytes.byteLength,
    vfsEntries: manifestVfs,
  };

  entries.unshift(
    {
      fileName: 'manifest.json',
      content: JSON.stringify(manifest, null, 2),
    },
    {
      fileName: 'smart_cut_quote.db',
      content: dbBytes,
    },
  );

  const zipBytes = await buildZipArchive(entries);
  const zipSha256 = await sha256Hex(zipBytes);
  return { zipBytes, manifest, zipSha256 };
}

export async function parseWorkshopBackupPayload(
  rawBytes: Uint8Array,
): Promise<ParsedWorkshopBackup> {
  if (isSqliteMagic(rawBytes)) {
    return {
      kind: 'raw_sqlite',
      dbBytes: rawBytes,
      dbSha256: await sha256Hex(rawBytes),
      vfsFiles: [],
    };
  }

  if (!isZipMagic(rawBytes)) {
    throw new Error(
      'File sao lưu không đúng định dạng (.smartcut.zip hoặc SQLite .db).',
    );
  }

  const extracted = await extractZipArchive(rawBytes, MAX_BACKUP_ZIP_UNCOMPRESSED_BYTES);
  const byName = new Map(extracted.map((e) => [e.fileName, e]));

  const manifestEntry = byName.get('manifest.json');
  let manifest: WorkshopBackupManifest | undefined;
  if (manifestEntry) {
    const parsed = JSON.parse(manifestEntry.text()) as Partial<WorkshopBackupManifest>;
    if (parsed.format !== WORKSHOP_BACKUP_FORMAT) {
      throw new Error(`Phiên bản gói sao lưu không được hỗ trợ (${String(parsed.format)}).`);
    }
    manifest = parsed as WorkshopBackupManifest;
  }

  const dbFileName = manifest?.dbFile || 'smart_cut_quote.db';
  const dbEntry = byName.get(dbFileName);
  if (!dbEntry) {
    throw new Error('Gói sao lưu .smartcut.zip bị thiếu tệp cơ sở dữ liệu smart_cut_quote.db.');
  }
  if (!isSqliteMagic(dbEntry.bytes)) {
    throw new Error('Tệp smart_cut_quote.db bên trong gói sao lưu không phải SQLite 3 hợp lệ.');
  }

  const actualDbSha = await sha256Hex(dbEntry.bytes);
  if (manifest?.dbSha256 && actualDbSha !== manifest.dbSha256.toLowerCase()) {
    throw new Error('Kiểm tra toàn vẹn SHA-256 cơ sở dữ liệu trong gói sao lưu thất bại.');
  }

  const vfsFiles: Array<{ vfsPath: string; bytes: Uint8Array; sha256: string }> = [];
  if (manifest && Array.isArray(manifest.vfsEntries)) {
    for (const entryMeta of manifest.vfsEntries) {
      if (!entryMeta.vfsPath || !entryMeta.zipPath || !shouldBundleVfsPath(entryMeta.vfsPath)) {
        continue;
      }
      const fileEntry = byName.get(entryMeta.zipPath);
      if (!fileEntry) continue;
      const actualSha = await sha256Hex(fileEntry.bytes);
      if (entryMeta.sha256 && actualSha !== entryMeta.sha256.toLowerCase()) {
        throw new Error(`Tệp bản vẽ "${entryMeta.zipPath}" trong gói sao lưu bị lỗi SHA-256.`);
      }
      vfsFiles.push({
        vfsPath: entryMeta.vfsPath,
        bytes: fileEntry.bytes,
        sha256: actualSha,
      });
    }
  }

  return {
    kind: 'zip_bundle',
    dbBytes: dbEntry.bytes,
    dbSha256: actualDbSha,
    vfsFiles,
    manifest,
  };
}
