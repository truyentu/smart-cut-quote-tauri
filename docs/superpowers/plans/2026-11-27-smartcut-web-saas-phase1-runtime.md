# SmartCut Web SaaS — Phase 1 (Single-Codebase PlatformAdapter & Browser WASM Runtime) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use brand-dev-kit:subagent-driven-development (recommended) or brand-dev-kit:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable the full `smart-cut-quote` application (DXF/DWG upload, multi-part split, Auto-Heal, MiniCAD 2D, QuickPart, Photo-to-CAD, Pricing V3, Hybrid Nesting + Remnants, PDF Quote + VietQR, Job Sheet PDF, Excel, 4-Layer CAM DXF, and `.db` Backup/Restore) to run 100% in a standard web browser with zero installation while keeping the Windows `.exe` Tauri build 100% intact from the exact same codebase.

**Architecture:** Introduce a clean runtime-switched `PlatformAdapter` (`src/platform/`) that selects `TauriPlatform` inside Tauri Desktop (and legacy Tauri-mocked unit tests) or `WebPlatform` in a pure browser (`VITE_PLATFORM=web` or absence of `window.__TAURI_INTERNALS__`). On Web, CAD files live in a content-addressed `vfs://workspace/<sha256>/<name>` store backed by IndexedDB, relational data runs at 0ms latency via `sql.js` (SQLite compiled to WASM) applying the exact 7 registered Tauri SQL migrations (`001`..`006` + `012`), and heavy CPU workloads (`sparrow` Nesting + `acadrust` AutoCAD `.dwg` decoding) run inside a cancellable ES Module Web Worker (`smartCutCompute.worker.ts`).

**Tech Stack:** React 19, TypeScript 5.8, Vite 7, Vitest 4, `sql.js` (SQLite WASM), Rust 2021 + `wasm-bindgen` (`smart-cut-wasm`: `sparrow` + `jagua-rs` v2.0 + `acadrust` v0.6.8), IndexedDB, Web Workers.

---

## File Structure & Responsibility Map

### Created Files
- `wasm/src/dwg.rs` — Pure-Rust in-memory AutoCAD `.dwg` → UTF-8 `.dxf` converter (`acadrust` + block explosion + `BoundedVecWriter` bomb guard) exposed via `#[wasm_bindgen]`.
- `smart-cut-quote/src/platform/types.ts` — Unified TypeScript interfaces (`PlatformMode`, `PickedFile`, `IExtendedFileService`, `IDialogService`, `IComputeService`, `ILicenseAdapter`, `IBackupAdapter`, `IAppPlatform`).
- `smart-cut-quote/src/platform/runtime.ts` — Deterministic environment detector (`getPlatformMode()`, `isWebPlatform()`, `setPlatformModeForTests()`).
- `smart-cut-quote/src/platform/web/WebFileService.ts` — Content-addressed `vfs://workspace/<sha256>/<filename>` text & binary virtual filesystem with hot RAM map + IndexedDB (`smartcut_vfs_v1`) persistence.
- `smart-cut-quote/src/platform/web/WebSqliteDatabase.ts` — `sql.js` WASM `IDatabase` adapter with `_scq_migrations` ledger, automatic execution of the 7 registered SQLite migrations (`001`..`006`, `012`), debounced IndexedDB persistence (`smartcut_sqlite_v1`), and binary `.db` import/export.
- `smart-cut-quote/src/platform/web/WebDialogService.ts` — Browser `<input type="file">` picker (auto-ingesting selected files into `WebFileService`) and `Blob` `<a download>` saver (plus optional PDF new-tab preview).
- `smart-cut-quote/src/platform/web/wasmOutputMapper.ts` — Pure mapper translating `smart-cut-wasm` snake_case `WasmNestingResult` (`svg`, `placements[].x/y/rotation`) into Desktop `NestingOutput` (`svg_string`, `layouts[].position_x/position_y/rotation_degrees`).
- `smart-cut-quote/src/platform/web/worker/smartCutCompute.worker.ts` — Dedicated Web Worker loading `/wasm/smart_cut_wasm.js` + `/wasm/smart_cut_wasm_bg.wasm` to execute `convert_dwg_to_dxf_wasm` and `run_nesting_wasm` off the main UI thread.
- `smart-cut-quote/src/platform/web/WebComputeService.ts` — Promise RPC client for `smartCutCompute.worker.ts` with worker termination/restart support (`cancelActiveNesting()`).
- `smart-cut-quote/src/platform/tauri/TauriPlatform.ts` — Wraps all existing `@tauri-apps/*` calls (`invoke`, `open`, `save`, `readTextFile`, `writeTextFile`, `writeFile`, `getCurrentWebview`) behind `IAppPlatform` with zero behavioral change on Desktop.
- `smart-cut-quote/src/platform/index.ts` — Singleton platform registry (`bootstrapPlatform()`, `getAppPlatform()`).
- `smart-cut-quote/src/platform/__tests__/webFileService.test.ts` — Unit tests for `vfs://` read/write/copy/replace & SHA-256 verification.
- `smart-cut-quote/src/platform/__tests__/webSqliteDatabase.test.ts` — Integration tests for `sql.js` running all 7 SQLite migrations + core repository CRUD + binary `.db` export/restore roundtrip.
- `smart-cut-quote/src/platform/__tests__/wasmOutputMapper.test.ts` — Unit tests verifying 100% field parity between WASM nesting output and `NestingOutput`.
- `smart-cut-quote/src/platform/__tests__/noDirectTauriImports.test.ts` — Static AST/regex guard ensuring no production file outside `src/platform/tauri/` imports `@tauri-apps/*`.

### Modified Files
- `wasm/Cargo.toml` — Add `acadrust = "0.6.8"`.
- `wasm/src/lib.rs` — Export `pub mod dwg;`.
- `packages/core/package.json` — Remove unused `"@tauri-apps/api"` dependency.
- `smart-cut-quote/package.json` — Add `sql.js` (`^1.13.0`), `@types/sql.js`, and scripts `dev:web`, `build:web`, `preview:web`.
- `smart-cut-quote/vite.config.ts` — Exclude `sql-wasm.wasm` / `smart_cut_wasm` from broken bundling, add `vendor-sql` chunking, and relax `strictPort` when running `dev:web`.
- `smart-cut-quote/scripts/obfuscate.mjs` — Skip `smartCutCompute.worker*` and `vendor-*` chunks during desktop JS obfuscation.
- `smart-cut-quote/src/main.tsx` — Call `await bootstrapPlatform()` before mounting `<App />`.
- **20 Tauri Call-Site Migrations** (replacing direct `@tauri-apps/*` imports with `getAppPlatform()`):
  1. `smart-cut-quote/src/services/licenseService.ts`
  2. `smart-cut-quote/src/services/dwgConverterService.ts`
  3. `smart-cut-quote/src/services/dxfParserService.ts`
  4. `smart-cut-quote/src/services/dxfWriterService.ts`
  5. `smart-cut-quote/src/services/nestingService.ts`
  6. `smart-cut-quote/src/services/nestingDxfExportService.ts`
  7. `smart-cut-quote/src/services/pdfService.ts`
  8. `smart-cut-quote/src/services/jobSheetPdfService.ts`
  9. `smart-cut-quote/src/services/excelExportService.ts`
  10. `smart-cut-quote/src/services/databaseBackupService.ts`
  11. `smart-cut-quote/src/services/feedbackService.ts`
  12. `smart-cut-quote/src/components/Feedback/FeedbackDialog.tsx`
  13. `smart-cut-quote/src/components/FileList/FileUploadButton.tsx`
  14. `smart-cut-quote/src/pages/FileUpload.tsx` (also adds HTML5 DOM `onDragOver`/`onDrop` for Web!)
  15. `smart-cut-quote/src/components/Viewer/DxfViewer.tsx`
  16. `smart-cut-quote/src/components/Viewer/DxfThumbnail.tsx`
  17. `smart-cut-quote/src/components/Viewer/SvgViewer.tsx`
  18. `smart-cut-quote/src/components/dxf-editor/DxfRepairDialog.tsx`
  19. `smart-cut-quote/src/components/QuickPart/QuickPartDialog.tsx`
  20. MiniCAD & Photo-to-CAD bridges: `src/components/mini-cad/dxfFileSession.ts`, `src/components/mini-cad/useCadFiles.ts`, `src/components/mini-cad/quoteBridge.ts`, `src/features/photo-to-cad/bridge/photoCadQuoteBridge.ts`, `src/features/photo-to-cad/components/PhotoToCadModal.tsx`.

---

### Task 1: Add Pure-Rust `.DWG` → `.DXF` WASM Converter (`wasm/src/dwg.rs`) & Build WASM Artifacts

**Files:**
- Modify: `wasm/Cargo.toml`
- Create: `wasm/src/dwg.rs`
- Modify: `wasm/src/lib.rs`
- Output Artifacts: `smart-cut-quote/public/wasm/smart_cut_wasm.js`, `smart-cut-quote/public/wasm/smart_cut_wasm_bg.wasm`

- [ ] **Step 1: Add `acadrust` dependency to `wasm/Cargo.toml`**

Edit `wasm/Cargo.toml` to add `acadrust = "0.6.8"` under `[dependencies]`:

```toml
# AutoCAD DWG R12..R2018+ in-memory reader & DXF writer (pure Rust)
acadrust = "0.6.8"
```

- [ ] **Step 2: Create `wasm/src/dwg.rs` with bounded in-memory DWG conversion & Rust unit tests**

Create `wasm/src/dwg.rs`:

```rust
use acadrust::entities::EntityType;
use acadrust::objects::ObjectType;
use acadrust::{CadDocument, DwgReader, DxfReader, DxfVersion, DxfWriter};
use std::io::{Cursor, Write};
use wasm_bindgen::prelude::*;

const MAX_DWG_BYTES: usize = 50 * 1024 * 1024;
const MAX_CONVERTED_DXF_BYTES: usize = 100 * 1024 * 1024;
const MAX_EXPLODED_ENTITIES: usize = 50_000;
const MAX_INSERT_EXPLODE_PASSES: usize = 4;

struct BoundedVecWriter {
    buf: Vec<u8>,
    max_bytes: usize,
}

impl BoundedVecWriter {
    fn with_limit(capacity: usize, max_bytes: usize) -> Self {
        Self {
            buf: Vec::with_capacity(capacity.min(max_bytes)),
            max_bytes,
        }
    }
}

impl Write for BoundedVecWriter {
    fn write(&mut self, data: &[u8]) -> std::io::Result<usize> {
        if self.buf.len().saturating_add(data.len()) > self.max_bytes {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                format!(
                    "Converted DXF exceeded maximum allowed size ({} MB)",
                    self.max_bytes / (1024 * 1024)
                ),
            ));
        }
        self.buf.extend_from_slice(data);
        Ok(data.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

fn map_dxf_version(target: &str) -> DxfVersion {
    match target.trim().to_ascii_uppercase().as_str() {
        "ACAD12" => DxfVersion::AC1009,
        "ACAD14" | "ACAD2000" | "ACAD2004" | "ACAD2007" => DxfVersion::AC1021,
        "ACAD2010" => DxfVersion::AC1024,
        "ACAD2013" => DxfVersion::AC1027,
        _ => DxfVersion::AC1032,
    }
}

fn explode_model_space_inserts(doc: &mut CadDocument) {
    for _ in 0..MAX_INSERT_EXPLODE_PASSES {
        if doc.entity_count() >= MAX_EXPLODED_ENTITIES {
            break;
        }
        let inserts: Vec<(acadrust::Handle, EntityType)> = doc
            .model_space_entities()
            .filter_map(|e| match e {
                EntityType::Insert(ins) if !ins.is_minsert() => {
                    Some((ins.common.handle, e.clone()))
                }
                _ => None,
            })
            .collect();

        if inserts.is_empty() {
            break;
        }

        let mut exploded_any = false;
        for (handle, insert_entity) in inserts {
            let parts = doc.explode_entity(&insert_entity);
            if parts.is_empty() {
                continue;
            }
            if doc.entity_count().saturating_add(parts.len()) > MAX_EXPLODED_ENTITIES {
                break;
            }
            let _ = doc.remove_entity(handle);
            for part in parts {
                let _ = doc.add_entity(part);
            }
            exploded_any = true;
        }

        if !exploded_any {
            break;
        }
    }
}

fn sanitize_document_for_dxf_export(doc: &mut CadDocument) {
    doc.objects.retain(|_, obj| {
        !matches!(
            obj,
            ObjectType::Unknown {
                raw_dxf_codes: None,
                ..
            }
        )
    });
}

pub fn convert_dwg_bytes_to_dxf_string(
    bytes: &[u8],
    target_version: &str,
    audit: bool,
) -> Result<String, String> {
    if bytes.is_empty() || bytes.len() > MAX_DWG_BYTES {
        return Err(format!(
            "Kích thước file DWG vượt giới hạn cho phép (1 byte .. {} MB)",
            MAX_DWG_BYTES / (1024 * 1024)
        ));
    }

    let mut doc = match DwgReader::from_stream(Cursor::new(bytes)).read() {
        Ok(mut d) => {
            if audit {
                let _ = d.repair();
            }
            d
        }
        Err(strict_err) => match DwgReader::from_stream(Cursor::new(bytes)).recover() {
            Ok(recovered) => recovered.document,
            Err(_) => match DxfReader::from_reader(Cursor::new(bytes.to_vec()))
                .and_then(|r| r.recover())
            {
                Ok(recovered_dxf) => recovered_dxf.document,
                Err(_) => {
                    return Err(format!("Không đọc được cấu trúc file DWG: {strict_err}"));
                }
            },
        },
    };

    explode_model_space_inserts(&mut doc);
    sanitize_document_for_dxf_export(&mut doc);
    if audit {
        let _ = doc.repair();
    }

    let out_ver = map_dxf_version(target_version);
    let est_cap = (doc.entity_count() + 64).saturating_mul(512);
    let mut writer = BoundedVecWriter::with_limit(est_cap, MAX_CONVERTED_DXF_BYTES);

    DxfWriter::new(&doc)
        .with_version(out_ver)
        .write_to_writer(&mut writer)
        .map_err(|e| format!("Lỗi kết xuất DXF từ DWG: {e}"))?;

    if writer.buf.is_empty() {
        return Err("Kết quả chuyển đổi DWG sang DXF rỗng".to_string());
    }

    String::from_utf8(writer.buf).map_err(|e| format!("Lỗi mã hóa UTF-8 DXF: {e}"))
}

#[wasm_bindgen]
pub fn convert_dwg_to_dxf_wasm(
    dwg_bytes: &[u8],
    target_version: Option<String>,
    audit: Option<bool>,
) -> Result<String, JsValue> {
    let ver = target_version.unwrap_or_else(|| "ACAD2018".to_string());
    let should_audit = audit.unwrap_or(true);
    convert_dwg_bytes_to_dxf_string(dwg_bytes, &ver, should_audit)
        .map_err(|err| JsValue::from_str(&err))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_empty_input() {
        let err = convert_dwg_bytes_to_dxf_string(&[], "ACAD2018", true).unwrap_err();
        assert!(err.contains("vượt giới hạn"));
    }

    #[test]
    fn recovers_misnamed_ascii_dxf_bytes() {
        let sample_dxf = b"0\nSECTION\n2\nENTITIES\n0\nLINE\n8\n0\n10\n0.0\n20\n0.0\n11\n100.0\n21\n50.0\n0\nENDSEC\n0\nEOF\n";
        let out = convert_dwg_bytes_to_dxf_string(sample_dxf, "ACAD2018", true)
            .expect("misnamed DXF should recover cleanly");
        assert!(out.contains("ENTITIES"));
        assert!(out.contains("LINE"));
    }
}
```

- [ ] **Step 3: Export `dwg` module in `wasm/src/lib.rs`**

Update `wasm/src/lib.rs` to include `pub mod dwg;` right below `pub mod nesting;`:

```rust
pub mod dwg;
pub mod nesting;
```

- [ ] **Step 4: Run `cargo test` in `wasm/` and build WebAssembly bundle into `smart-cut-quote/public/wasm/`**

Run in PowerShell:
```powershell
Set-Location "c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\wasm"
cargo test; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
wasm-pack build --target web --release --out-dir "../smart-cut-quote/public/wasm" --out-name "smart_cut_wasm"
```
*(If `wasm-pack` is not installed globally, run `cargo build --target wasm32-unknown-unknown --release` followed by `wasm-bindgen --target web --out-dir ../smart-cut-quote/public/wasm --out-name smart_cut_wasm target/wasm32-unknown-unknown/release/smart_cut_wasm.wasm`.)*
Expected: `test result: ok` and `smart_cut_wasm.js` + `smart_cut_wasm_bg.wasm` generated in `smart-cut-quote/public/wasm/`.

---

### Task 2: Create `PlatformAdapter` Contracts, Runtime Selector & `WebFileService` (`vfs://` + IndexedDB)

**Files:**
- Create: `smart-cut-quote/src/platform/types.ts`
- Create: `smart-cut-quote/src/platform/runtime.ts`
- Create: `smart-cut-quote/src/platform/web/WebFileService.ts`
- Test: `smart-cut-quote/src/platform/__tests__/webFileService.test.ts`

- [ ] **Step 1: Write the failing `WebFileService` & runtime selector test**

Create `smart-cut-quote/src/platform/__tests__/webFileService.test.ts`:

```ts
import { describe, it, expect, beforeEach } from 'vitest';
import { WebFileService } from '../web/WebFileService';
import { getPlatformMode, setPlatformModeForTests } from '../runtime';

describe('Platform Runtime & WebFileService (vfs://)', () => {
  let vfs: WebFileService;

  beforeEach(() => {
    setPlatformModeForTests(null);
    vfs = new WebFileService({ disableIndexedDb: true });
  });

  it('defaults to tauri mode in Vitest unless overridden to web', () => {
    expect(getPlatformMode()).toBe('tauri');
    setPlatformModeForTests('web');
    expect(getPlatformMode()).toBe('web');
  });

  it('ingests text files into deterministic vfs://workspace/<sha256>/<name> paths and reads them back', async () => {
    const dxf = '0\nSECTION\n2\nENTITIES\n0\nEOF\n';
    const path = await vfs.ingestTextFile('Bracket A.dxf', dxf);
    expect(path).toMatch(/^vfs:\/\/workspace\/[0-9a-f]{64}\/Bracket_A\.dxf$/);
    expect(await vfs.readTextFile(path)).toBe(dxf);
  });

  it('supports MiniCAD createCadPartCopy, replaceCadFile, and binary image storage', async () => {
    const created = await vfs.createCadPartCopy('req-1', '0\nEOF\n');
    expect(created.path).toMatch(/^vfs:\/\/workspace\//);
    expect(created.content).toBe('0\nEOF\n');

    const updatedContent = '0\nSECTION\n0\nENDSEC\n0\nEOF\n';
    const replaced = await vfs.replaceCadFile(created.path, 'req-2', updatedContent);
    expect(replaced.path).toBe(created.path);
    expect(await vfs.readTextFile(created.path)).toBe(updatedContent);

    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const imgPath = await vfs.ingestBinaryFile('part.png', pngBytes);
    expect(Array.from(await vfs.readBinaryFile(imgPath))).toEqual([0x89, 0x50, 0x4e, 0x47]);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run:
```powershell
Set-Location "c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\smart-cut-quote"
npx vitest run src/platform/__tests__/webFileService.test.ts
```
Expected: FAIL (`Cannot find module '../web/WebFileService'`).

- [ ] **Step 3: Implement `types.ts`, `runtime.ts`, and `WebFileService.ts`**

Create `smart-cut-quote/src/platform/types.ts`:

```ts
import type { IDatabase, IFileService } from '@smart-cut/core/interfaces';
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
  createCadPartCopy(requestId: string, content: string): Promise<{ path: string; content: string }>;
  createCadSelectedCopy(sourcePath: string, requestId: string, content: string): Promise<{ path: string; content: string }>;
  replaceCadFile(path: string, requestId: string, content: string): Promise<{ path: string; content: string }>;
}

export interface IDialogService {
  openFiles(options: {
    multiple?: boolean;
    directory?: boolean;
    filters?: FileFilterSpec[];
  }): Promise<string[] | null>;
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
  restoreWithDialog(): Promise<RestoreResult | null>;
  validateBackup(sourcePath: string): Promise<BackupValidationResult>;
}

export interface IAppPlatform {
  readonly mode: PlatformMode;
  readonly database: IDatabase;
  readonly files: IExtendedFileService;
  readonly dialogs: IDialogService;
  readonly compute: IComputeService;
  readonly license: ILicenseAdapter;
  readonly backup: IBackupAdapter;
  subscribeNativeFileDrop(onPathsDropped: (paths: string[]) => void, onDragState?: (hovering: boolean) => void): () => void;
  takePendingRustCrash(): Promise<unknown | null>;
  submitFeedbackReport(payload: unknown): Promise<unknown>;
  submitCrashReport(payload: unknown): Promise<void>;
}
```

Create `smart-cut-quote/src/platform/runtime.ts`:

```ts
import type { PlatformMode } from './types';

let testModeOverride: PlatformMode | null = null;

export function setPlatformModeForTests(mode: PlatformMode | null): void {
  testModeOverride = mode;
}

export function getPlatformMode(): PlatformMode {
  if (testModeOverride) {
    return testModeOverride;
  }
  if (import.meta.env.VITE_PLATFORM === 'web') {
    return 'web';
  }
  if (import.meta.env.MODE === 'test') {
    return 'tauri';
  }
  if (typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window) {
    return 'tauri';
  }
  return 'web';
}

export function isWebPlatform(): boolean {
  return getPlatformMode() === 'web';
}
```

Create `smart-cut-quote/src/platform/web/WebFileService.ts`:

```ts
import type { IExtendedFileService } from '../types';

const IDB_NAME = 'smartcut_vfs_v1';
const IDB_STORE = 'files';

interface StoredVfsEntry {
  path: string;
  bytes: Uint8Array;
  updatedAt: number;
}

function sanitizeFileName(raw: string): string {
  const base = raw.split(/[/\\]/).pop() || 'part.dxf';
  const cleaned = base.replace(/[^a-zA-Z0-9._-]/g, '_');
  return cleaned.length > 0 ? cleaned : 'part.dxf';
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export class WebFileService implements IExtendedFileService {
  private readonly memory = new Map<string, Uint8Array>();
  private readonly disableIndexedDb: boolean;
  private dbPromise: Promise<IDBDatabase | null> | null = null;

  constructor(options?: { disableIndexedDb?: boolean }) {
    this.disableIndexedDb = Boolean(options?.disableIndexedDb) || typeof indexedDB === 'undefined';
  }

  private openIdb(): Promise<IDBDatabase | null> {
    if (this.disableIndexedDb) return Promise.resolve(null);
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve) => {
        try {
          const req = indexedDB.open(IDB_NAME, 1);
          req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) {
              db.createObjectStore(IDB_STORE, { keyPath: 'path' });
            }
          };
          req.onsuccess = () => resolve(req.result);
          req.onerror = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }
    return this.dbPromise;
  }

  private async persistEntry(path: string, bytes: Uint8Array): Promise<void> {
    this.memory.set(path, bytes);
    const db = await this.openIdb();
    if (!db) return;
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put({ path, bytes, updatedAt: Date.now() } satisfies StoredVfsEntry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  }

  private async loadEntry(path: string): Promise<Uint8Array | null> {
    const cached = this.memory.get(path);
    if (cached) return cached;
    const db = await this.openIdb();
    if (!db) return null;
    return new Promise((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(path);
      req.onsuccess = () => {
        const entry = req.result as StoredVfsEntry | undefined;
        if (entry?.bytes) {
          const copy = new Uint8Array(entry.bytes);
          this.memory.set(path, copy);
          resolve(copy);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => resolve(null);
    });
  }

  async ingestBinaryFile(fileName: string, data: Uint8Array): Promise<string> {
    const hash = await sha256Hex(data);
    const safeName = sanitizeFileName(fileName);
    const vfsPath = `vfs://workspace/${hash}/${safeName}`;
    await this.persistEntry(vfsPath, new Uint8Array(data));
    return vfsPath;
  }

  async ingestTextFile(fileName: string, content: string): Promise<string> {
    const bytes = new TextEncoder().encode(content);
    return this.ingestBinaryFile(fileName, bytes);
  }

  async readBinaryFile(path: string): Promise<Uint8Array> {
    const found = await this.loadEntry(path);
    if (!found) {
      throw new Error(`Không tìm thấy file trong bộ nhớ trình duyệt: ${path}`);
    }
    return new Uint8Array(found);
  }

  async writeBinaryFile(path: string, data: Uint8Array): Promise<void> {
    await this.persistEntry(path, new Uint8Array(data));
  }

  async readTextFile(path: string): Promise<string> {
    const bytes = await this.readBinaryFile(path);
    return new TextDecoder('utf-8').decode(bytes);
  }

  async writeTextFile(path: string, content: string): Promise<void> {
    await this.persistEntry(path, new TextEncoder().encode(content));
  }

  async createCadPartCopy(requestId: string, content: string): Promise<{ path: string; content: string }> {
    const safeReq = sanitizeFileName(requestId || crypto.randomUUID());
    const vfsPath = `vfs://workspace/cad-copy-${safeReq}/${safeReq}.dxf`;
    await this.writeTextFile(vfsPath, content);
    return { path: vfsPath, content };
  }

  async createCadSelectedCopy(sourcePath: string, requestId: string, content: string): Promise<{ path: string; content: string }> {
    const base = sanitizeFileName(sourcePath).replace(/\.dxf$/i, '');
    const safeReq = sanitizeFileName(requestId || crypto.randomUUID());
    const vfsPath = `vfs://workspace/cad-sel-${safeReq}/${base}-${safeReq}.dxf`;
    await this.writeTextFile(vfsPath, content);
    return { path: vfsPath, content };
  }

  async replaceCadFile(path: string, _requestId: string, content: string): Promise<{ path: string; content: string }> {
    await this.writeTextFile(path, content);
    return { path, content };
  }
}
```

- [ ] **Step 4: Re-run `webFileService.test.ts` to verify PASS**

Run:
```powershell
npx vitest run src/platform/__tests__/webFileService.test.ts
```
Expected: `3 passed`.

---

### Task 3: Implement `WebSqliteDatabase` (`sql.js` WASM + 7 Registered Migrations + Binary `.db` Export/Restore)

**Files:**
- Modify: `smart-cut-quote/package.json`
- Create: `smart-cut-quote/src/platform/web/WebSqliteDatabase.ts`
- Test: `smart-cut-quote/src/platform/__tests__/webSqliteDatabase.test.ts`

- [ ] **Step 1: Install `sql.js` and `@types/sql.js` in `smart-cut-quote`, and copy `sql-wasm.wasm` to `public/wasm/`**

Run:
```powershell
Set-Location "c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\smart-cut-quote"
npm install sql.js@^1.13.0 --save
npm install @types/sql.js@^1.4.9 --save-dev
New-Item -ItemType Directory -Force -Path "public\wasm" | Out-Null
Copy-Item "..\node_modules\sql.js\dist\sql-wasm.wasm" "public\wasm\sql-wasm.wasm" -Force -ErrorAction SilentlyContinue
if (-not (Test-Path "public\wasm\sql-wasm.wasm")) {
  Copy-Item "node_modules\sql.js\dist\sql-wasm.wasm" "public\wasm\sql-wasm.wasm" -Force
}
```

- [ ] **Step 2: Write the failing `WebSqliteDatabase` migration & CRUD test**

Create `smart-cut-quote/src/platform/__tests__/webSqliteDatabase.test.ts`:

```ts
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

    // Restore into a brand-new WebSqliteDatabase instance and verify quote persists without duplicate migration errors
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
});
```

- [ ] **Step 3: Implement `smart-cut-quote/src/platform/web/WebSqliteDatabase.ts`**

Create `smart-cut-quote/src/platform/web/WebSqliteDatabase.ts`:

```ts
import initSqlJs, { type Database as SqlJsDatabase, type SqlValue } from 'sql.js';
import type { IDatabase } from '@smart-cut/core/interfaces';

import mig001 from '../../../src-tauri/migrations/001_initial_schema.sql?raw';
import mig002 from '../../../src-tauri/migrations/002_simplify_operations.sql?raw';
import mig003 from '../../../src-tauri/migrations/003_add_material_pricing.sql?raw';
import mig004 from '../../../src-tauri/migrations/004_add_nesting_settings.sql?raw';
import mig005 from '../../../src-tauri/migrations/005_add_tasks.sql?raw';
import mig006 from '../../../src-tauri/migrations/006_add_production_tracking.sql?raw';
import mig012 from '../../../src-tauri/migrations/012_consolidated_revisions_tasks_settings.sql?raw';

const REGISTERED_MIGRATIONS: ReadonlyArray<{ version: number; name: string; sql: string }> = [
  { version: 1, name: '001_initial_schema.sql', sql: mig001 },
  { version: 2, name: '002_simplify_operations.sql', sql: mig002 },
  { version: 3, name: '003_add_material_pricing.sql', sql: mig003 },
  { version: 4, name: '004_add_nesting_settings.sql', sql: mig004 },
  { version: 5, name: '005_add_tasks.sql', sql: mig005 },
  { version: 6, name: '006_add_production_tracking.sql', sql: mig006 },
  { version: 7, name: '012_consolidated_revisions_tasks_settings.sql', sql: mig012 },
];

const IDB_NAME = 'smartcut_sqlite_v1';
const IDB_STORE = 'snapshots';
const SNAPSHOT_KEY = 'primary_workspace_db';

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

  // Detect databases imported from Tauri Desktop (which use `_sqlx_migrations` instead of `_scq_migrations`)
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
  replaceDatabaseBytes(bytes: Uint8Array): Promise<void>;
  flushPersistence(): Promise<void>;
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
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  const persistNow = async () => {
    if (options?.disableIndexedDb) return;
    const bytes = sqlDb.export();
    await saveSnapshotToIdb(bytes);
  };

  const schedulePersist = () => {
    options?.onMutation?.();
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

    async execute(sql: string, params: unknown[] = []): Promise<{ lastInsertId: number; rowsAffected: number }> {
      const upper = sql.trim().toUpperCase();
      if (upper.startsWith('BEGIN')) {
        inTransactionDepth++;
        sqlDb.run(sql);
        return { lastInsertId: 0, rowsAffected: 0 };
      }
      if (upper === 'COMMIT' || upper === 'END TRANSACTION') {
        inTransactionDepth = Math.max(0, inTransactionDepth - 1);
        sqlDb.run(sql);
        schedulePersist();
        return { lastInsertId: 0, rowsAffected: 0 };
      }
      if (upper === 'ROLLBACK') {
        inTransactionDepth = Math.max(0, inTransactionDepth - 1);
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

      schedulePersist();
      return { lastInsertId, rowsAffected };
    },

    exportBytes(): Uint8Array {
      return sqlDb.export();
    },

    async replaceDatabaseBytes(bytes: Uint8Array): Promise<void> {
      const candidate = new SQL.Database(bytes);
      // Verify SQLite integrity before swapping active connection
      const check = candidate.exec('PRAGMA integrity_check');
      const status = check[0]?.values?.[0]?.[0];
      if (status !== 'ok') {
        candidate.close();
        throw new Error(`File sao lưu SQLite không hợp lệ: ${String(status)}`);
      }
      applyRegisteredMigrations(candidate);
      sqlDb.close();
      sqlDb = candidate;
      await persistNow();
    },

    async flushPersistence(): Promise<void> {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      await persistNow();
    },
  };
}
```

- [ ] **Step 4: Run `webSqliteDatabase.test.ts` to verify PASS**

Run:
```powershell
npx vitest run src/platform/__tests__/webSqliteDatabase.test.ts
```
Expected: `1 passed`.

---

### Task 4: Implement `WebDialogService`, `wasmOutputMapper` & `WebComputeService` (`smartCutCompute.worker.ts`)

**Files:**
- Create: `smart-cut-quote/src/platform/web/wasmOutputMapper.ts`
- Create: `smart-cut-quote/src/platform/web/worker/smartCutCompute.worker.ts`
- Create: `smart-cut-quote/src/platform/web/WebComputeService.ts`
- Create: `smart-cut-quote/src/platform/web/WebDialogService.ts`
- Test: `smart-cut-quote/src/platform/__tests__/wasmOutputMapper.test.ts`

- [ ] **Step 1: Write the failing `wasmOutputMapper` test**

Create `smart-cut-quote/src/platform/__tests__/wasmOutputMapper.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import { mapWasmNestingToDesktopOutput, type RawWasmNestingResult } from '../web/wasmOutputMapper';

describe('mapWasmNestingToDesktopOutput', () => {
  it('maps single-strip and multi-bin WASM snake_case fields cleanly to Desktop NestingOutput', () => {
    const raw: RawWasmNestingResult = {
      svg: '<svg id="strip"></svg>',
      utilization: 0.764,
      strip_width: 1220,
      strip_height: 2440,
      computation_time_secs: 4.2,
      solver_used: 'hybrid-sparrow',
      paired_items_count: 2,
      shared_cut_length_mm: 340.5,
      placements: [
        { item_id: 0, x: 10, y: 20, rotation: 90, reflected: false, ext_transform: true, nested_in_hole_of: 1 },
      ],
      multi_bin_result: {
        total_sheets: 1,
        overall_utilization: 0.764,
        unplaced_item_ids: [],
        effective_sheets: 0.85,
        usable_remnant_width: 360,
        usable_remnant_height: 1220,
        remnant_sheets_used: 1,
        remnant_area_mm2: 500000,
        standard_area_mm2: 0,
        bins: [
          {
            bin_index: 0,
            width_used: 860,
            height: 1220,
            max_width: 1220,
            utilization: 0.764,
            svg_string: '<svg id="bin0"></svg>',
            sheet_id: 'rem_1',
            sheet_label: 'Inox lẻ 1220x1220',
            is_remnant: true,
            usable_remnant_width: 360,
            placed_items: [
              { item_id: 0, x: 10, y: 20, rotation: 90, original_strip_x: 10, ext_transform: true, nested_in_hole_of: 1 },
            ],
          },
        ],
      },
    };

    const mapped = mapWasmNestingToDesktopOutput(raw, 'batch_1', 1);
    expect(mapped.svg_string).toBe('<svg id="strip"></svg>');
    expect(mapped.total_items_placed).toBe(1);
    expect(mapped.layouts[0]).toMatchObject({
      item_id: 0,
      position_x: 10,
      position_y: 20,
      rotation_degrees: 90,
      ext_transform: true,
      nested_in_hole_of: 1,
    });
    expect(mapped.multi_bin_result?.bins[0].placed_items[0].rotation_degrees).toBe(90);
    expect(mapped.multi_bin_result?.remnant_sheets_used).toBe(1);
  });
});
```

- [ ] **Step 2: Implement `wasmOutputMapper.ts`, `smartCutCompute.worker.ts`, `WebComputeService.ts`, and `WebDialogService.ts`**

Create `smart-cut-quote/src/platform/web/wasmOutputMapper.ts`:

```ts
export interface RawWasmPlacement {
  item_id: number;
  x: number;
  y: number;
  rotation: number;
  reflected?: boolean;
  ext_transform?: boolean;
  nested_in_hole_of?: number;
}

export interface RawWasmBinPlacement {
  item_id: number;
  x: number;
  y: number;
  rotation: number;
  original_strip_x: number;
  reflected?: boolean;
  ext_transform?: boolean;
  nested_in_hole_of?: number;
}

export interface RawWasmNestingResult {
  svg: string;
  utilization: number;
  strip_width: number;
  strip_height: number;
  placements: RawWasmPlacement[];
  computation_time_secs: number;
  solver_used?: string;
  paired_items_count?: number;
  shared_cut_length_mm?: number;
  multi_bin_result?: {
    bins: Array<{
      bin_index: number;
      width_used: number;
      height: number;
      max_width: number;
      placed_items: RawWasmBinPlacement[];
      utilization: number;
      svg_string?: string;
      sheet_id?: string;
      sheet_label?: string;
      is_remnant?: boolean;
      usable_remnant_width?: number;
    }>;
    total_sheets: number;
    overall_utilization: number;
    unplaced_item_ids: number[];
    effective_sheets?: number;
    usable_remnant_width?: number;
    usable_remnant_height?: number;
    remnant_sheets_used?: number;
    remnant_area_mm2?: number;
    standard_area_mm2?: number;
  };
}

export function mapWasmNestingToDesktopOutput(
  raw: RawWasmNestingResult,
  instanceName = 'web_nesting',
  itemsRequested?: number,
) {
  const unplaced = raw.multi_bin_result?.unplaced_item_ids ?? [];
  return {
    instance_name: instanceName,
    strip_width: raw.strip_width,
    strip_height: raw.strip_height,
    total_items_placed: raw.placements.length,
    layouts: raw.placements.map((p) => ({
      item_id: p.item_id,
      position_x: p.x,
      position_y: p.y,
      rotation_degrees: p.rotation,
      reflected: p.reflected,
      ext_transform: p.ext_transform,
      nested_in_hole_of: p.nested_in_hole_of,
    })),
    utilization: raw.utilization,
    computation_time_secs: raw.computation_time_secs,
    status: unplaced.length === 0 ? 'Complete' : 'Partial',
    items_requested: itemsRequested ?? raw.placements.length + unplaced.length,
    unplaced_item_ids: unplaced,
    svg_string: raw.svg,
    solver_used: raw.solver_used,
    paired_items_count: raw.paired_items_count,
    shared_cut_length_mm: raw.shared_cut_length_mm,
    multi_bin_result: raw.multi_bin_result
      ? {
          ...raw.multi_bin_result,
          bins: raw.multi_bin_result.bins.map((b) => ({
            ...b,
            placed_items: b.placed_items.map((bp) => ({
              item_id: bp.item_id,
              x: bp.x,
              y: bp.y,
              rotation_degrees: bp.rotation,
              original_strip_x: bp.original_strip_x,
              reflected: bp.reflected,
              ext_transform: bp.ext_transform,
              nested_in_hole_of: bp.nested_in_hole_of,
            })),
          })),
        }
      : undefined,
  };
}
```

Create `smart-cut-quote/src/platform/web/worker/smartCutCompute.worker.ts`:

```ts
type WorkerRequest =
  | { id: string; kind: 'dwg'; bytes: Uint8Array; targetVersion?: string; audit?: boolean }
  | { id: string; kind: 'nesting'; jsonInput: string; configJson: string };

type WorkerResponse =
  | { id: string; ok: true; result: string }
  | { id: string; ok: false; error: string };

interface SmartCutWasmExports {
  default: (wasmUrl: string) => Promise<unknown>;
  run_nesting_wasm: (jsonStr: string, configJson: string) => string;
  convert_dwg_to_dxf_wasm: (bytes: Uint8Array, targetVersion?: string, audit?: boolean) => string;
}

let wasmReadyPromise: Promise<SmartCutWasmExports> | null = null;

async function ensureWasmLoaded(): Promise<SmartCutWasmExports> {
  if (!wasmReadyPromise) {
    wasmReadyPromise = (async () => {
      const glueUrl = new URL('/wasm/smart_cut_wasm.js', self.location.origin).href;
      const wasmBinUrl = new URL('/wasm/smart_cut_wasm_bg.wasm', self.location.origin).href;
      const mod = (await import(/* @vite-ignore */ glueUrl)) as SmartCutWasmExports;
      await mod.default(wasmBinUrl);
      return mod;
    })().catch((err) => {
      wasmReadyPromise = null;
      throw err;
    });
  }
  return wasmReadyPromise;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    const wasm = await ensureWasmLoaded();
    if (msg.kind === 'dwg') {
      const dxf = wasm.convert_dwg_to_dxf_wasm(msg.bytes, msg.targetVersion ?? 'ACAD2018', msg.audit ?? true);
      self.postMessage({ id: msg.id, ok: true, result: dxf } satisfies WorkerResponse);
      return;
    }
    if (msg.kind === 'nesting') {
      const rawJson = wasm.run_nesting_wasm(msg.jsonInput, msg.configJson);
      self.postMessage({ id: msg.id, ok: true, result: rawJson } satisfies WorkerResponse);
      return;
    }
  } catch (err) {
    self.postMessage({
      id: msg.id,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    } satisfies WorkerResponse);
  }
};
```

Create `smart-cut-quote/src/platform/web/WebComputeService.ts`:

```ts
import type { DwgConversionAdapterResult, IComputeService, IExtendedFileService } from '../types';
import { mapWasmNestingToDesktopOutput, type RawWasmNestingResult } from './wasmOutputMapper';

export class WebComputeService implements IComputeService {
  private worker: Worker | null = null;
  private pending = new Map<string, { resolve: (val: string) => void; reject: (err: Error) => void }>();

  constructor(private readonly files: IExtendedFileService) {}

  private getWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('./worker/smartCutCompute.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (e: MessageEvent<{ id: string; ok: boolean; result?: string; error?: string }>) => {
        const entry = this.pending.get(e.data.id);
        if (!entry) return;
        this.pending.delete(e.data.id);
        if (e.data.ok && typeof e.data.result === 'string') {
          entry.resolve(e.data.result);
        } else {
          entry.reject(new Error(e.data.error || 'WASM Worker execution failed'));
        }
      };
      this.worker.onerror = (err) => {
        const error = new Error(err.message || 'WASM Worker crashed');
        for (const [, p] of this.pending) p.reject(error);
        this.pending.clear();
        this.worker?.terminate();
        this.worker = null;
      };
    }
    return this.worker;
  }

  private callWorker(payload: Record<string, unknown>, transfer: Transferable[] = []): Promise<string> {
    const id = crypto.randomUUID();
    const worker = this.getWorker();
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage({ ...payload, id }, transfer);
    });
  }

  async isDwgConversionAvailable(): Promise<boolean> {
    return true;
  }

  async convertDwgPathToDxf(
    dwgPath: string,
    options?: { targetVersion?: string; audit?: boolean },
  ): Promise<DwgConversionAdapterResult> {
    const t0 = performance.now();
    const dwgBytes = await this.files.readBinaryFile(dwgPath);
    const inputBytes = dwgBytes.byteLength;
    const workerCopy = new Uint8Array(dwgBytes);
    const dxfString = await this.callWorker(
      {
        kind: 'dwg',
        bytes: workerCopy,
        targetVersion: options?.targetVersion ?? 'ACAD2018',
        audit: options?.audit ?? true,
      },
      [workerCopy.buffer],
    );
    const origName = (dwgPath.split('/').pop() || 'drawing.dwg').replace(/\.dwg$/i, '.dxf');
    const dxfPath = await this.files.ingestTextFile(origName, dxfString);
    return {
      dxfPath,
      inputBytes,
      outputBytes: new TextEncoder().encode(dxfString).byteLength,
      elapsedMs: Math.round(performance.now() - t0),
    };
  }

  async runNestingIntegrated<TInput extends Record<string, unknown>, TOutput>(input: TInput): Promise<TOutput> {
    const jsonInput = String(input.json_input ?? '{}');
    const configPayload = {
      time_limit: input.time_limit ?? 15,
      seed: input.seed,
      use_early_termination: input.use_early_termination ?? true,
      n_workers: 1,
      mode: input.mode,
      multi_bin: input.multi_bin,
      part_spacing: input.part_spacing,
      sheet_margin: input.sheet_margin,
      rotation_mode: input.rotation_mode,
      enable_part_in_hole: true,
      enable_hybrid_rect: true,
      enable_pre_pairing: true,
    };
    const rawJson = await this.callWorker({
      kind: 'nesting',
      jsonInput,
      configJson: JSON.stringify(configPayload),
    });
    const parsed = JSON.parse(rawJson) as RawWasmNestingResult & { error?: string };
    if (parsed.error) {
      throw new Error(parsed.error);
    }
    return mapWasmNestingToDesktopOutput(parsed) as unknown as TOutput;
  }

  cancelActiveNesting(): void {
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    for (const [, p] of this.pending) {
      p.reject(new Error('Đã hủy tác vụ xếp phôi'));
    }
    this.pending.clear();
  }
}
```

Create `smart-cut-quote/src/platform/web/WebDialogService.ts`:

```ts
import type { FileFilterSpec, IDialogService, IExtendedFileService } from '../types';

function buildAcceptString(filters?: FileFilterSpec[]): string {
  if (!filters || filters.length === 0) return '';
  const exts = filters.flatMap((f) => f.extensions.map((ext) => `.${ext.replace(/^\./, '')}`));
  return Array.from(new Set(exts)).join(',');
}

function triggerBrowserDownload(blob: Blob, fileName: string, openPreviewInBrowser = false): void {
  const url = URL.createObjectURL(blob);
  if (openPreviewInBrowser) {
    window.open(url, '_blank', 'noopener,noreferrer');
  }
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export class WebDialogService implements IDialogService {
  constructor(private readonly files: IExtendedFileService) {}

  async openFiles(options: {
    multiple?: boolean;
    directory?: boolean;
    filters?: FileFilterSpec[];
  }): Promise<string[] | null> {
    if (typeof document === 'undefined') return null;
    return new Promise((resolve) => {
      const input = document.createElement('input');
      input.type = 'file';
      input.multiple = Boolean(options.multiple);
      const accept = buildAcceptString(options.filters);
      if (accept) input.accept = accept;

      let settled = false;
      const finish = (res: string[] | null) => {
        if (settled) return;
        settled = true;
        resolve(res);
      };

      input.onchange = async () => {
        const list = input.files ? Array.from(input.files) : [];
        if (list.length === 0) {
          finish(null);
          return;
        }
        try {
          const paths: string[] = [];
          for (const f of list) {
            const bytes = new Uint8Array(await f.arrayBuffer());
            const vfsPath = await this.files.ingestBinaryFile(f.name, bytes);
            paths.push(vfsPath);
          }
          finish(paths);
        } catch {
          finish(null);
        }
      };

      input.oncancel = () => finish(null);
      input.click();
    });
  }

  async saveTextOutput(options: {
    defaultFileName: string;
    content: string;
    mimeType?: string;
  }): Promise<string | null> {
    const safeName = options.defaultFileName.split(/[/\\]/).pop() || 'export.dxf';
    const blob = new Blob([options.content], {
      type: options.mimeType ?? 'application/dxf;charset=utf-8',
    });
    triggerBrowserDownload(blob, safeName, false);
    return safeName;
  }

  async saveBinaryOutput(options: {
    defaultFileName: string;
    data: Uint8Array;
    mimeType: string;
    openPreviewInBrowser?: boolean;
  }): Promise<string | null> {
    const safeName = options.defaultFileName.split(/[/\\]/).pop() || 'export.bin';
    const blob = new Blob([options.data], { type: options.mimeType });
    triggerBrowserDownload(blob, safeName, Boolean(options.openPreviewInBrowser));
    return safeName;
  }
}
```

- [ ] **Step 3: Run `wasmOutputMapper.test.ts` to verify PASS**

Run:
```powershell
npx vitest run src/platform/__tests__/wasmOutputMapper.test.ts
```
Expected: `1 passed`.

---

### Task 5: Assemble `TauriPlatform` + `WebPlatform`, Bootstrap `main.tsx`, and Migrate All 20 Tauri Call-Sites

**Files:**
- Create: `smart-cut-quote/src/platform/tauri/TauriPlatform.ts`
- Create: `smart-cut-quote/src/platform/web/WebPlatform.ts`
- Create: `smart-cut-quote/src/platform/index.ts`
- Modify: `smart-cut-quote/src/main.tsx`
- Modify: `packages/core/package.json`
- Modify: All 20 Tauri call-site files listed in the File Structure map above
- Test: `smart-cut-quote/src/platform/__tests__/noDirectTauriImports.test.ts`

- [ ] **Step 1: Write the static guard test `noDirectTauriImports.test.ts` (RED first)**

Create `smart-cut-quote/src/platform/__tests__/noDirectTauriImports.test.ts`:

```ts
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const srcRoot = path.resolve(testDir, '../..');

function walkTsFiles(dir: string, acc: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'test') continue;
      walkTsFiles(full, acc);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      acc.push(full);
    }
  }
  return acc;
}

describe('Single-Codebase Platform Boundary Guard', () => {
  it('forbids direct @tauri-apps/* runtime imports outside src/platform/tauri/ and legacy platform shims', () => {
    const allowedPrefix = path.resolve(srcRoot, 'platform', 'tauri');
    const legacyShims = new Set([
      path.resolve(srcRoot, 'platform', 'TauriDatabase.ts'),
      path.resolve(srcRoot, 'platform', 'TauriFileService.ts'),
    ]);

    const violations: string[] = [];
    for (const file of walkTsFiles(srcRoot)) {
      if (file.startsWith(allowedPrefix) || legacyShims.has(file)) continue;
      const content = fs.readFileSync(file, 'utf8');
      if (/from\s+['"]@tauri-apps\//.test(content) || /import\(\s*['"]@tauri-apps\//.test(content)) {
        violations.push(path.relative(srcRoot, file));
      }
    }

    expect(violations).toEqual([]);
  });
});
```

- [ ] **Step 2: Run `noDirectTauriImports.test.ts` to observe exact list of 20 files to migrate**

Run:
```powershell
npx vitest run src/platform/__tests__/noDirectTauriImports.test.ts
```
Expected: FAIL listing the ~20 production files currently importing `@tauri-apps/*`.

- [ ] **Step 3: Create `TauriPlatform.ts`, `WebPlatform.ts`, and `src/platform/index.ts`, then update `main.tsx`**

Create `smart-cut-quote/src/platform/tauri/TauriPlatform.ts` wrapping `@tauri-apps/api/core` (`invoke`), `@tauri-apps/plugin-dialog` (`open`, `save`), `@tauri-apps/plugin-fs` (`readTextFile`, `writeTextFile`, `writeFile`), `@tauri-apps/api/webview` (`getCurrentWebview`), and `tauriDatabase` / `tauriFileService` so Desktop behavior and existing Vitest mocks remain 100% identical.

Create `smart-cut-quote/src/platform/web/WebPlatform.ts` combining `WebFileService`, `createWebSqliteDatabase`, `WebDialogService`, `WebComputeService`, Web `.db` Backup/Restore (downloading `db.exportBytes()` as `SmartCut_Backup_YYYY-MM-DD.db` and restoring via `db.replaceDatabaseBytes(pickedBytes)`), and Phase 1 Web Evaluation License (`{ state: 'Trial', started_at, trial_end, days_left: 30 }` ready to connect to Phase 2 `/saas/me`).

Create `smart-cut-quote/src/platform/index.ts`:

```ts
import { initDatabase } from '@smart-cut/core/database/connection';
import { initFileService } from '@smart-cut/core/platform';
import { getPlatformMode } from './runtime';
import type { IAppPlatform } from './types';
import { createTauriPlatform } from './tauri/TauriPlatform';
import { createWebPlatform } from './web/WebPlatform';

let activePlatform: IAppPlatform | null = null;

export async function bootstrapPlatform(): Promise<IAppPlatform> {
  const mode = getPlatformMode();
  if (activePlatform && activePlatform.mode === mode) {
    return activePlatform;
  }
  activePlatform = mode === 'tauri' ? createTauriPlatform() : await createWebPlatform();
  initDatabase(activePlatform.database);
  initFileService(activePlatform.files);
  return activePlatform;
}

export function getAppPlatform(): IAppPlatform {
  if (!activePlatform) {
    // Synchronous fallback for Vitest unit tests that import services directly without running main.tsx
    if (getPlatformMode() === 'tauri') {
      activePlatform = createTauriPlatform();
      initDatabase(activePlatform.database);
      initFileService(activePlatform.files);
      return activePlatform;
    }
    throw new Error('Platform not initialized. Call await bootstrapPlatform() before rendering.');
  }
  return activePlatform;
}

export function resetPlatformForTests(): void {
  activePlatform = null;
}
```

Update `smart-cut-quote/src/main.tsx`:

```tsx
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { bootstrapPlatform } from './platform';

async function start() {
  await bootstrapPlatform();
  ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );
}

void start();
```

- [ ] **Step 4: Migrate all 20 call-sites to `getAppPlatform()` and add HTML5 Drag-and-Drop on `FileUpload.tsx` & `PhotoToCadModal.tsx`**

Key replacements across the 20 files:
1. `read_dxf_file` / `readTextFile` → `getAppPlatform().files.readTextFile(path)`
2. `write_dxf_file` / `writeTextFile` → `getAppPlatform().files.writeTextFile(path, content)`
3. `read_image_bytes` → `getAppPlatform().files.readBinaryFile(path)`
4. `create_cad_part_copy` / `create_cad_selected_copy` / `replace_cad_file` in `dxfFileSession.ts`, `QuickPartDialog.tsx`, `quoteBridge.ts`, `photoCadQuoteBridge.ts` → `getAppPlatform().files.createCadPartCopy(...)` / `createCadSelectedCopy(...)` / `replaceCadFile(...)`
5. `open(...)` in `FileUploadButton.tsx`, `useCadFiles.ts`, `nestingDxfExportService.ts`, `FeedbackDialog.tsx` → `getAppPlatform().dialogs.openFiles(...)`
6. `save(...)` + `writeFile(...)` in `pdfService.ts` (passing `openPreviewInBrowser: true`), `jobSheetPdfService.ts` (`openPreviewInBrowser: true`), `excelExportService.ts`, `nestingDxfExportService.ts`, `DxfRepairDialog.tsx` → `getAppPlatform().dialogs.saveBinaryOutput(...)` / `saveTextOutput(...)`
7. `convert_dwg_to_dxf` / `is_dwg_conversion_available` in `dwgConverterService.ts` → `getAppPlatform().compute.convertDwgPathToDxf(...)` / `isDwgConversionAvailable()`
8. `run_nesting_integrated` in `nestingService.ts` → `getAppPlatform().compute.runNestingIntegrated(...)`
9. `getCurrentWebview().onDragDropEvent(...)` in `FileUpload.tsx` and `PhotoToCadModal.tsx` → `getAppPlatform().subscribeNativeFileDrop(...)` **PLUS** standard React `onDragOver` / `onDrop` handlers on the dropzone container that ingest `event.dataTransfer.files` into `getAppPlatform().files.ingestBinaryFile(...)` when `isWebPlatform()` is true!
10. Remove unused `"@tauri-apps/api": "2.9.0"` from `packages/core/package.json`.

- [ ] **Step 5: Run `noDirectTauriImports.test.ts` AND the entire existing Vitest test suite**

Run:
```powershell
Set-Location "c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\smart-cut-quote"
npx vitest run
```
Expected: `noDirectTauriImports.test.ts` PASSES (`violations: []`) AND all existing MiniCAD, Nesting, Migration, and FS scope tests PASS with zero regressions.

---

### Task 6: Configure `vite.config.ts`, `scripts/obfuscate.mjs`, Web Build Scripts & Live Browser E2E Verification

**Files:**
- Modify: `smart-cut-quote/package.json`
- Modify: `smart-cut-quote/vite.config.ts`
- Modify: `smart-cut-quote/scripts/obfuscate.mjs`

- [ ] **Step 1: Add `dev:web`, `build:web`, and `preview:web` scripts in `smart-cut-quote/package.json`**

Update `"scripts"` in `smart-cut-quote/package.json`:

```json
"dev:web": "vite --mode web --port 5173",
"build:web": "tsc && vite build --mode web",
"preview:web": "vite preview --port 4173"
```

- [ ] **Step 2: Update `smart-cut-quote/vite.config.ts` and `smart-cut-quote/scripts/obfuscate.mjs`**

In `smart-cut-quote/vite.config.ts`:
- Set `strictPort: mode !== 'web'` so `dev:web` does not fail if port `1420` is busy.
- Add `if (id.includes('/sql.js/')) return 'vendor-sql';` inside `build.rollupOptions.output.manualChunks`.

In `smart-cut-quote/scripts/obfuscate.mjs`:
- Add `file.startsWith('smartCutCompute.worker') ||` alongside `file.startsWith('photoCad.worker') ||` so desktop obfuscation leaves the ES module worker glue untouched.

- [ ] **Step 3: Execute Full Verification Gate (Tests + Web Production Build + Desktop Production Frontend Build)**

Run in PowerShell:
```powershell
Set-Location "c:\Users\Kamira\Documents\Coding_project\smart+quote\smart-cut-quote-tauri\smart-cut-quote"
npx vitest run; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run build:web; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
npm run build; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
```
Expected:
1. All Vitest unit & integration suites pass (`0` failures).
2. `npm run build:web` succeeds cleanly with `dist/wasm/smart_cut_wasm_bg.wasm` and `dist/wasm/sql-wasm.wasm` present in `dist/`.
3. `npm run build` (Desktop TypeScript + Vite + Obfuscator pipeline) succeeds cleanly with zero errors.

- [ ] **Step 4: Live Zero-Install Browser Smoke Verification**

Start `npx vite preview --port 4173` and verify in Chrome/Browser:
1. Open `http://localhost:4173` — Dashboard loads instantly with SQLite WASM initialized (`0` Tauri errors in console).
2. Create New Quote → Upload both `.dxf` and AutoCAD `.dwg` files → Verify `.dwg` converts in-browser via `acadrust` WASM and parts render in `DxfViewer`.
3. Open a part in **MiniCAD**, edit & save back to quote via `vfs://`.
4. Run **Nesting** with custom sheet dimensions (`1250 × 2000 mm`) via `smartCutCompute.worker.ts` (`sparrow` WASM) → Verify SVG layout & utilization render cleanly.
5. Export **PDF Quote (with VietQR)** and **4-Layer CAM DXF** → Verify browser downloads trigger and PDF opens cleanly in a new tab.
