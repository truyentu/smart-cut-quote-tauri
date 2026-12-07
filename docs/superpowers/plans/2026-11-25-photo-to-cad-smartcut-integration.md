# Photo-to-2D-CAD SmartCut Quote Integration Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use brand-dev-kit:subagent-driven-development (or coordinated swarm workers with strict disjoint file ownership) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Integrate the verified v3 MVTec HALCON (`Inside-Out Select='first'` + `Closed 360° Polar DP Seam`) + FreeCAD `@salusoft89/planegcs` WASM 2D Photo-to-CAD engine into `smart-cut-quote-tauri/smart-cut-quote` with a Lazy Web Worker, Multi-Photo Queue Modal, Scale Safety Gate, direct QuoteStore handoff, and MiniCAD (`/cad`) curved-entity (`ARC`) handoff.

**Architecture:** Place the pure TypeScript vision + CAD solver engine under `src/features/photo-to-cad/core/`, execute heavy image decoding + sub-pixel tracing + WASM constraint solving off-main-thread inside a lazy-loaded module Web Worker (`src/features/photo-to-cad/worker/`), isolate `@salusoft89/planegcs` into a dedicated `vendor-planegcs` Rollup chunk skipped by `scripts/obfuscate.mjs`, and connect a shared `PhotoToCadModal` (supporting 1..N queued workshop photos) to `/upload` (button + `tauri://file-drop`), `/library` (button), and `/cad` (`CadRibbon` button) via two clean bridges (`photoCadQuoteBridge.ts` and `photoCadMiniCadBridge.ts` + `ARC` support in `partDocument.ts`).

**Tech Stack:** TypeScript 5.8, React 19, MUI v7 (`@mui/material`), Zustand 5, Vite 7 Web Workers, `@salusoft89/planegcs` (`^1.3.0` WASM), `exifr` (`^7.1.3`), `@tauri-apps/api` / `@tauri-apps/plugin-fs` / `@tauri-apps/plugin-dialog`, Vitest 4.

---

## File Structure & Strict Ownership Map

### Created Files (`smart-cut-quote-tauri/smart-cut-quote/`)
- `src/features/photo-to-cad/core/types.ts` — Shared types (`RgbaImage`, `CalibrationConfig`, `TraceParams`, `CadPrimitive`, `TraceReport`, `TracePipelineOutput`, etc.)
- `src/features/photo-to-cad/core/calibration/arucoDict.ts` — Canonical OpenCV `DICT_4X4_50` & board specs (`a4-board`, `lsquare-300x200`)
- `src/features/photo-to-cad/core/calibration/homography.ts` — DLT homography solver & perspective warp
- `src/features/photo-to-cad/core/calibration/arucoDetector.ts` — Marker detector + upper-plane manual caliper scale solver
- `src/features/photo-to-cad/core/calibration/browserImageLoader.ts` — Browser/WebView2 File/Uint8Array + EXIF orientation decoder (`RgbaImage`)
- `src/features/photo-to-cad/core/vision/coarseRoi.ts` — Downsampled Lab ROI + glare sealing + Pass A/B coarse hole seeds
- `src/features/photo-to-cad/core/vision/subpixelEdges.ts` — Full-res v3 HALCON `Inside-Out` 9-px measure box + 96-ray cyclic Polar DP seam + pitch-black bore guard
- `src/features/photo-to-cad/core/vision/segmentPart.ts` — Segmentation facade
- `src/features/photo-to-cad/core/vision/tracePipeline.ts` — Orchestrator (`initCadSolver`, `traceWorkshopPhoto`)
- `src/features/photo-to-cad/core/primitives/fitPrimitives.ts` — Consensus/MAD TLS lines, Taubin circles, G1 fillets, oblong slots
- `src/features/photo-to-cad/core/cad-solver/designIntent.ts` — Datum alignment, symmetry detection, bolt/slot grouping, metric bore snapping (`<= 125 mm`)
- `src/features/photo-to-cad/core/cad-solver/planeGcsSolver.ts` — FreeCAD `@salusoft89/planegcs` WASM wrapper (Vite asset URL compatible)
- `src/features/photo-to-cad/core/dxfWriter.ts` — `AC1015` (`$INSUNITS=4`) DXF writer with PAV leader de-collision & `includeDimensions` toggle
- `src/features/photo-to-cad/worker/photoCad.worker.ts` — Dedicated module Web Worker running `initCadSolver()` + `traceWorkshopPhoto()`
- `src/features/photo-to-cad/worker/photoCadWorkerClient.ts` — Async RPC client with sequential queue scheduling, cancellation, and fallback inline execution for Node/Vitest
- `src/features/photo-to-cad/bridge/photoCadQuoteBridge.ts` — Scale Safety Gate (`canAddPhotoToQuote`) + `addPhotoItemToQuote` (`create_cad_part_copy` -> `processAndSplitDxfFiles` -> `useQuoteStore`)
- `src/features/photo-to-cad/bridge/photoCadMiniCadBridge.ts` — Converts `CadPrimitive[]` (`POLYLINE` bulges & `SLOT`s decomposed into exact `LINE` + `ARC`) + `DIM` non-cut layer into a new MiniCAD tab (`workspaceSession`)
- `src/features/photo-to-cad/components/PhotoToCadButton.tsx` — Reusable trigger button for `/upload` and `/library`
- `src/features/photo-to-cad/components/PhotoQueueStrip.tsx` — Left sidebar queue list showing 1..N photos, status badges, and "+ Thêm ảnh"
- `src/features/photo-to-cad/components/PhotoOverlayCanvas.tsx` — Zoomable/pannable dual-mode preview (`Ảnh gốc + Viền Overlay` / `Bản vẽ CAD 2D`) + 2-point interactive ruler tool
- `src/features/photo-to-cad/components/PhotoToCadModal.tsx` — Full Multi-Photo Queue Studio Dialog with Calibration controls, `PlaneGCS` toggles, Quantity input, Scale Safety Gate banner, "Thêm vào Báo giá" (auto-advance), "Thêm tất cả ảnh đã chuẩn", and "Mở trong MiniCAD"
- `src/features/photo-to-cad/__tests__/photoCadMetrology.test.ts` — Metrology regression tests (ArUco tilted `±0.4 mm`, `002.jpg` `183/120 mm`, `004.jpg` `146.5×196.57 / Ø80 mm`)
- `src/features/photo-to-cad/__tests__/photoCadBridges.test.ts` — Unit & integration tests for Scale Safety Gate, `ARC` in `partDocument.ts`, QuoteStore bridge, and MiniCAD bridge

### Modified Files (`smart-cut-quote-tauri/smart-cut-quote/`)
- `package.json` — Add `@salusoft89/planegcs: "^1.3.0"` and `exifr: "^7.1.3"`
- `vite.config.ts` — Add `worker: { format: 'es' }` and `build.rollupOptions.output.manualChunks` isolating `@salusoft89/planegcs` into `vendor-planegcs`
- `scripts/obfuscate.mjs` — Skip `vendor-planegcs*.js` so Emscripten WASM glue is never corrupted or slowed down by `controlFlowFlattening`
- `src/components/mini-cad/partDocument.ts` — Extend `Primitive` & `PartEntity` to support `ArcEntity` (`type: 'ARC'`) alongside `LINE`, `CIRCLE`, `POLYLINE` so curved fillets & slots in MiniCAD pass `preparePartDocument()` and `addDrawingToQuote()` with exact curved polygon tessellation and arc length
- `src/pages/FileUpload.tsx` — Add `<PhotoToCadButton origin="/upload" />` + route dropped `.jpg/.jpeg/.png/.webp/.heic/.heif` paths in `tauri://file-drop` into `PhotoToCadModal` queue
- `src/pages/PartLibrary.tsx` — Add `<PhotoToCadButton origin="/library" />` next to `<NewPartButton origin="/library" />`
- `src/components/mini-cad/CadRibbon.tsx` & `src/pages/MiniCad.tsx` — Add `Import Ảnh` ribbon button opening `PhotoToCadModal` in `minicad` mode

---

## Task 1: Dependencies, Vite/Obfuscator Config, Core Metrology Engine & Lazy Web Worker (`@cv-fitter`)

**Files:**
- Modify: `smart-cut-quote/package.json`
- Modify: `smart-cut-quote/vite.config.ts`
- Modify: `smart-cut-quote/scripts/obfuscate.mjs`
- Create: `smart-cut-quote/src/features/photo-to-cad/core/**`
- Create: `smart-cut-quote/src/features/photo-to-cad/worker/photoCad.worker.ts`
- Create: `smart-cut-quote/src/features/photo-to-cad/worker/photoCadWorkerClient.ts`

- [ ] **Step 1: Install `@salusoft89/planegcs` and `exifr` & configure Vite + Obfuscator**
  - Run `npm install @salusoft89/planegcs@^1.3.0 exifr@^7.1.3 --no-audit --no-fund` inside `smart-cut-quote-tauri/smart-cut-quote`.
  - In `vite.config.ts`, configure:
    ```ts
    worker: {
      format: "es",
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes("@salusoft89/planegcs")) {
              return "vendor-planegcs";
            }
          },
        },
      },
    },
    ```
  - In `scripts/obfuscate.mjs`, skip `vendor-planegcs` chunks:
    ```js
    if (!file.endsWith('.js') || file.startsWith('vendor-planegcs')) continue;
    ```

- [ ] **Step 2: Port verified `core/` modules (`calibration/`, `vision/`, `primitives/`, `cad-solver/`, `dxfWriter.ts`, `types.ts`)**
  - Copy the clean browser/worker-compatible core modules from `photo-to-cad-lab/src/core/` into `smart-cut-quote/src/features/photo-to-cad/core/`.
  - IMPORTANT: Do NOT copy Node-only `imageLoader.ts` (`jpeg-js` / `pngjs` / `node:fs`) into production `src/features/photo-to-cad/core/calibration/`! Instead create `browserImageLoader.ts` (`loadImageFromFile(file: File): Promise<RgbaImage>` and `loadImageFromBytes(bytes: Uint8Array, filename: string, mimeType?: string): Promise<RgbaImage>`) using `exifr` + `createImageBitmap` / `HTMLImageElement` + offscreen `<canvas>`, with explicit friendly error message if Windows lacks HEIC/HEIF system codec. (Node tests can decode `.jpg` in test helpers.)
  - Ensure `planeGcsSolver.ts` resolves `@salusoft89/planegcs/dist/planegcs_dist/planegcs.wasm?url` cleanly in Vite/Browser/Worker AND falls back to Node `fs` resolution under Vitest (`typeof process !== 'undefined' && process.versions?.node`).

- [ ] **Step 3: Implement `photoCad.worker.ts` & `photoCadWorkerClient.ts`**
  - `photoCad.worker.ts` listens for `{ id, type: 'trace', image, calibration, params, dxfOptions }`, lazily awaits `initCadSolver()` once, runs `traceWorkshopPhoto()`, and posts `{ id, ok: true, output }` (transferring or cloning cleanly without retaining stale `RgbaImage` buffers).
  - `photoCadWorkerClient.ts` exports:
    - `runPhotoTraceAsync(req, signal?: AbortSignal): Promise<TracePipelineOutput>`: spawns the Worker lazily on first call in browser, supports `AbortSignal` cancellation for superseded slider/input edits, `disposePhotoCadWorker()` on modal close, and automatically falls back to direct in-process `initCadSolver() + traceWorkshopPhoto()` when `typeof Worker === 'undefined'` (Vitest jsdom/node).

- [ ] **Step 4: Verify TypeScript compilation of `core/` + `worker/`**
  - Run `npx tsc --noEmit` in `smart-cut-quote-tauri/smart-cut-quote` (`exit 0`).

---

## Task 2: MiniCAD `ARC` Support in `partDocument.ts` & Output Bridges (`@aruco-calib`)

**Files:**
- Modify: `smart-cut-quote/src/components/mini-cad/partDocument.ts`
- Create: `smart-cut-quote/src/features/photo-to-cad/bridge/photoCadQuoteBridge.ts`
- Create: `smart-cut-quote/src/features/photo-to-cad/bridge/photoCadMiniCadBridge.ts`
- Test: `smart-cut-quote/src/features/photo-to-cad/__tests__/photoCadBridges.test.ts`

- [ ] **Step 1: Write failing tests in `photoCadBridges.test.ts`**
  - Test 1 (`Scale Safety Gate`): `canAddPhotoToQuote('estimated-uncalibrated') === false`, `canAddPhotoToQuote('calibrated-manual') === true`, `canAddPhotoToQuote('calibrated-aruco') === true`; calling `addPhotoItemToQuote` with uncalibrated output throws a clear Vietnamese error before touching Tauri IPC or `quoteStore`.
  - Test 2 (`partDocument.ts` curved `ARC` round-trip): Build a filleted plate (`4 LINE`s + `1 quarter-circle ARC` R=20 on `100×80 mm` plate + `1 CIRCLE` hole Ø20) and an oblong slot (`2 LINE`s + `2 semicircular ARC`s) on Layer `0` (`#a4e7c2`), run `preparePartDocument(entities)`, assert `parts.length === 1`, exact `area` within `±0.5 mm²` of analytical `100*80 - (400 - 100*π) - 100*π`, exact `cutLength` within `±0.05 mm`, and `pierceCount === 2`.
  - Test 3 (`photoCadQuoteBridge`): Mock `persistCopy` + run real `processAndSplitDxfFiles` (or test content inspection) on `004`-like output (`146.5×196.57`, `Ø80` bore, `4` bolts, `2` slots, `quantity: 3`): assert emitted DXF has `0` entities on layer `DIM`, `hasOpenContours === false`, `quantity === 3`, `pierceCount === 8` (1 outer + 5 holes + 2 slots), and commits cleanly into `useQuoteStore`.
  - Test 4 (`photoCadMiniCadBridge`): Convert traced output with `POLYLINE` bulges (`001` R-fillet) + `SLOT` (`004` slot) + `CIRCLE` holes into MiniCAD workspace tab: verify Layer `0` contains only `LINE`, `CIRCLE`, `ARC`, `POLYLINE` (`#a4e7c2`), Layer `DIM` entities are marked `'non-cut'` in `cncIntents`, and `cutReadyEntitiesForQuote` -> `preparePartDocument` succeeds with `0` errors!

- [ ] **Step 2: Upgrade `src/components/mini-cad/partDocument.ts` to support `ArcEntity`**
  - Extend `Primitive = LineEntity | CircleEntity | ArcEntity` and `PartEntity = Primitive | PolylineEntity`.
  - Add exact CCW arc helpers (`arcStartPoint`, `arcEndPoint`, `arcSweepRad`, `arcPointAt`, `sampleArcPoints` with chord sagitta `<= 0.02 mm`, clamped `8..128` segments) and exact pairwise intersection checks (`LINE-ARC`, `CIRCLE-ARC`, `ARC-ARC` excluding valid shared tangent/corner endpoints within `EPS = 1e-5` for trig endpoint rounding!).
  - Note on trig endpoint tolerance: when `dxfDocument.ts` serializes `ARC` angles in degrees (`startAngle * 180 / Math.PI`) and `dxfParser` reads them back, `cx + r * cos(deg * π / 180)` can differ from the adjacent `LINE` endpoint by up to `~1e-6 * r` (`~1e-4 mm` on `R=100 mm`)! Ensure `buildContours` tolerance (`1e-3 mm`) and `same(p, q)` endpoint junction check for `ARC` endpoints use `ARC_JOIN_EPS = 1e-4` while keeping `1e-7` for pure straight `LINE`s so all existing MiniCAD strict `partDocument` tests stay `100% PASS`!

- [ ] **Step 3: Implement `photoCadQuoteBridge.ts` & `photoCadMiniCadBridge.ts`**
  - `photoCadQuoteBridge.ts`:
    - Enforces `canAddPhotoToQuote(output.report.scaleStatus)` and `draftSessionId` check.
    - Generates pure cut DXF via `writeCadDxf(output.primitives, output.report, { includeDimensions: false, autoLevelDxf: true, partName })`.
    - Calls `invoke('create_cad_part_copy', { requestId, content })`, runs `processAndSplitDxfFiles([saved.path], { readFileOverride: async () => saved.content })` (or standard `processAndSplitDxfFiles([saved.path])`), sets `name: cleanStem + '.dxf'` and `quantity: Math.max(1, Math.round(quantity))`, and adds to `useQuoteStore`.
  - `photoCadMiniCadBridge.ts`:
    - Decomposes leveled CAD Y-up `POLYLINE` with `bulge` into connected `LINE` + `ARC` entities (with exact shared endpoints!), `SLOT` into `2 LINE` + `2 semicircular ARC` entities, straight closed `POLYLINE` into `POLYLINE`, and `CIRCLE` into `CIRCLE` on Layer `0` (`color: '#a4e7c2'`), plus overall `W × H` & hole callout `TEXT`/`LINE` on Layer `DIM` (`color: '#00e5ff'`, registered as `'non-cut'` in `auxDoc.cncIntents`).
    - Calls `openCadFromQuote(origin)` (when opened from `/upload` or `/library`) or `createCadDrawing()` (when already inside `/cad`), populates `useEditorStore` entities + `bindLayerDocument` + `bindCadAuxDocument`, fits camera, and navigates to `/cad` (showing an intake notice if `scaleStatus === 'estimated-uncalibrated'`).

- [ ] **Step 4: Run Vitest on `photoCadBridges.test.ts` AND all existing MiniCAD tests**
  - Run `npx vitest run src/features/photo-to-cad/__tests__/photoCadBridges.test.ts src/components/mini-cad` (`100% PASS`).

---

## Task 3: Multi-Photo Queue UI (`PhotoToCadModal`) & Integration into `/upload`, `/library`, `/cad` (`@app-ui`)

**Files:**
- Create: `smart-cut-quote/src/features/photo-to-cad/components/PhotoToCadButton.tsx`
- Create: `smart-cut-quote/src/features/photo-to-cad/components/PhotoQueueStrip.tsx`
- Create: `smart-cut-quote/src/features/photo-to-cad/components/PhotoOverlayCanvas.tsx`
- Create: `smart-cut-quote/src/features/photo-to-cad/components/PhotoToCadModal.tsx`
- Modify: `smart-cut-quote/src/pages/FileUpload.tsx`
- Modify: `smart-cut-quote/src/pages/PartLibrary.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/CadRibbon.tsx`
- Modify: `smart-cut-quote/src/pages/MiniCad.tsx`

- [ ] **Step 1: Build `PhotoQueueStrip.tsx` & `PhotoOverlayCanvas.tsx`**
  - `PhotoQueueStrip`: displays queued items (`1..N`) with thumbnail, filename, status pill (`⏳ Đang xử lý`, `⚠️ Nhập kích thước`, `✅ Đã chuẩn`, `✔ Đã thêm`, `❌ Lỗi`), remove item button, and `+ Thêm ảnh` button (supports both browser `<input type="file" multiple accept="image/*,.heic,.heif">` and Tauri `@tauri-apps/plugin-dialog` `open({ multiple: true, filters: [{ name: 'Images', extensions: ['jpg','jpeg','png','webp','heic','heif'] }] })` + `@tauri-apps/plugin-fs` `readFile`).
  - `PhotoOverlayCanvas`: crisp HTML5 `<canvas>` with view switcher (`Ảnh gốc + Viền CAD` vs `Bản vẽ 2D sạch`), mouse-wheel zoom & drag pan, Fit-to-View button, green outer contour + cyan holes + magenta slots + pink `SYM` centerline + dimension tags, and interactive 2-point ruler mode (`Đo 2 điểm trên ảnh`).

- [ ] **Step 2: Build `PhotoToCadModal.tsx` & `PhotoToCadButton.tsx`**
  - Full-featured dark CAD Studio Dialog (`maxWidth="xl" fullWidth`, clean layout at `1440×900` with zero horizontal overflow):
    - Automatically processes queued photos sequentially via `runPhotoTraceAsync` (trying `aruco-auto` first; if no 4 markers found, traces at nominal scale with `scaleStatus: 'estimated-uncalibrated'` and focuses the `Rộng (mm)` / `Cao (mm)` caliper input).
    - Right inspector panel:
      - **1. Tỷ lệ & Hiệu chuẩn (`Calibration`):** `Tự động Bảng ArUco (A4 / L-Square)` vs `Thước kẹp thủ công` (`Chiều Rộng mm` / `Chiều Cao mm` / `Đo 2 điểm trên ảnh`) + `Độ dày phôi (mm)` (`Enter` immediately re-traces in `< 80 ms`).
      - **2. Chuẩn hóa Cơ khí (`PlaneGCS`):** toggles for `Đối xứng tự động (Symmetry)`, `Vuông góc 0°/90° (Ortho)`, `Song song đều (Parallel Strip)`, `Đồng bộ nhóm lỗ`, `Làm tròn lỗ hệ mét (Snap Metric Ø)`.
      - **3. Kết quả đo & Số lượng báo giá (`SL`):** `W × H mm`, diện tích `mm²`, chu vi cắt `mm`, danh sách lỗ/slot (cho phép sửa tay đường kính từng lỗ nếu muốn!), và ô `Số lượng (Quantity)`.
    - Bottom action bar with **Scale Safety Gate**:
      - If `origin !== 'minicad'`:
        - Primary button **"Thêm vào Báo giá"** (disabled when `!canAddPhotoToQuote(scaleStatus)` with clear inline warning; when clicked, calls `addPhotoItemToQuote`, marks item `added`, shows toast, and auto-selects next pending photo in Queue!).
        - Batch button **"Thêm tất cả ảnh đã chuẩn (`K`)"** when `K >= 2` items in Queue are calibrated and not yet added.
        - Secondary button **"Mở trong MiniCAD"** (always enabled once traced -> calls `openPhotoItemInMiniCad`).
      - If `origin === 'minicad'`:
        - Primary button **"Đưa vào Tab MiniCAD mới"** (calls `openPhotoItemInMiniCad` inside `/cad` and closes modal).

- [ ] **Step 3: Wire into `FileUpload.tsx`, `PartLibrary.tsx`, `CadRibbon.tsx` & `MiniCad.tsx`**
  - `FileUpload.tsx`:
    - Place `<PhotoToCadButton origin="/upload" externalQueuePaths={droppedImagePaths} onClearExternalPaths={...} />` right next to `<NewPartButton origin="/upload" />`.
    - In `handleDroppedFiles(paths)`: partition `paths` into `cadPaths` (`.dxf/.dwg`) and `imagePaths` (`.jpg/.jpeg/.png/.webp/.heic/.heif`). Process `cadPaths` exactly as before, and if `imagePaths.length > 0`, pass `imagePaths` to open `PhotoToCadModal` automatically!
  - `PartLibrary.tsx`:
    - Place `<PhotoToCadButton origin="/library" />` right next to `<NewPartButton origin="/library" />`.
  - `CadRibbon.tsx` & `MiniCad.tsx`:
    - Add optional `onOpenPhotoImport?(): void` prop to `CadRibbonProps` and a crisp ribbon button (`Import Ảnh` / `Photo → CAD`) in `CadRibbon.tsx`, wired in `MiniCad.tsx` to `<PhotoToCadModal open={photoModalOpen} onClose={...} origin="minicad" />`.

- [ ] **Step 4: Verify `npx tsc --noEmit` (`exit 0`)**

---

## Task 4: Full Metrology Suite, Zero-Regression Audit, Production Build & Live QA (`@verifier`)

**Files:**
- Create: `smart-cut-quote/src/features/photo-to-cad/__tests__/photoCadMetrology.test.ts`

- [ ] **Step 1: Add `photoCadMetrology.test.ts` inside `smart-cut-quote`**
  - Verify inside SmartCut Quote's own Vitest runner:
    1. Tilted synthetic ArUco A4 board (`100 × 60 mm` + `Ø20 mm` bore) recovers within `±0.40 mm` via `PlaneGCS` WASM.
    2. Real shop photo `pic/002.jpg` @ `OD = 183.0 mm`: RAW `ID` within `120.00 ± 0.50 mm`, snapped `ID = 120.00 mm`, `0` `[STD]` on OD.
    3. Real shop photo `pic/004.jpg` @ `W = 146.5 mm`: `H` within `196.50 ± 0.60 mm`, RAW `Bore` within `80.00 ± 0.60 mm`, snapped `Bore = 80.00 mm`, `4` bolts + `2` slots.
    4. Real shop photo `pic/001.jpg`: `5v, 1 arc` top-left fillet + `3` holes (`Ø30*`, `2× Ø8*`) → `photoCadMiniCadBridge` → `preparePartDocument` round-trip passes `100%`!

- [ ] **Step 2: Run full SmartCut Quote automated gates**
  - `npx tsc --noEmit` -> `exit 0`
  - `npx vitest run` -> `100% PASS` across ALL `83+` existing suites + new Photo-to-CAD suites
  - `npm run build` -> `exit 0` (runs `tsc && vite build && node scripts/obfuscate.mjs`; verify `dist/assets/vendor-planegcs-*.js` and `dist/assets/*.wasm` exist and are non-empty)

- [ ] **Step 3: Live `1440×900` UI & End-to-End Flow Verification**
  - Launch dev server (`npm run dev:cad` on `127.0.0.1:1420`), open in headless/live browser at `1440×900`:
    1. Open `/upload`, click **"Từ ảnh chụp"**, load a multi-photo queue (`002.jpg`, `004.jpg`, `001.jpg`).
    2. Confirm `Scale Safety Gate` disables **"Thêm vào Báo giá"** when uncalibrated, then unlocks immediately upon entering `183` on `002.jpg` (`ID = Ø120.00 mm`) and `146.5` on `004.jpg` (`146.50 × 196.57 mm`, `Ø80.00 mm`).
    3. Click **"Mở trong MiniCAD"** on `001.jpg` (or `004.jpg`) and verify `/cad` renders the crisp CAD entities + `Import Ảnh` ribbon button with `0` console errors and `0` layout overflow.
    4. Capture verification screenshots and stop the dev server (`:1420` listeners = `0`).
