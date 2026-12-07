# STEP Sheet Metal Unfolding — Milestone 4 (`CypCut` Batch `.ZIP` `.DXF` Export & Workshop PDF `Bending Instruction Card`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use brand-dev-kit:subagent-driven-development (recommended) or brand-dev-kit:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver Milestone 4 end-to-end across Desktop Windows (`.EXE` via Tauri) and Web SaaS (`>= 768px` PC/Tablet): (1) Single-part `.DXF` and batch **"Xuất ZIP trọn bộ file DXF"** export in both `StepAssemblyInspectorModal.tsx` and `PartLibrary.tsx` (`MobilePartLibraryView.tsx` on Tablet `>= 768px`) with standardized filenames (`<PartCode>_<Thickness>mm_<Material>_SL<Qty>[_VeTrai_L|_VePhai_R]_<CypCut|CleanCut>.dxf`), selectable **`DXF đủ đường chấn chuẩn CypCut`** (6-layer `AC1021` `Layer 0` 100% closed cut + `BEND_UP` + `BEND_DOWN` + `BEND_NOTE` + `COUNTERSINK_MARK` + `FORMING_MARK`) vs **`DXF sạch chỉ nét cắt`** (`Layer 0` only), and airtight commercial protection (`Guest`/`PendingZalo` locked behind `SaasAuthGate`, `Trial` 3 STEP files/day mid-session verified via `ensureStepQuotaAuthorized`, `Paid Active` & Desktop `.EXE` unlimited via `PlatformAdapter.dialogs`); and (2) Workshop Production Job Sheet PDF (`jobSheetPdfService.ts`) upgraded with **zero-price** **"Thẻ hướng dẫn chấn (`Bending Instruction Card`)"** pages for every bent part (`effectiveBendStrokes > 0`), rendering 3D Isometric views + post-bend `bbox3DMm` (`D×R×C mm`), 2D flat patterns with `B1..Bn` bend callouts matching the side-by-side Press-Brake table, prominent `VẾ TRÁI / VẾ PHẢI`, `COUNTERSINK`, `AUTO-RIP`, and DFM warning badges, and safe 2D DXF `BEND`-layer fallback.

**Architecture:** `zipArchive.ts` implements a standards-compliant PKZIP archive packer & extractor (`0x04034b50` / `0x02014b50` / `0x06054b50`, IEEE 802.3 CRC-32, UTF-8 EFS flag `0x0800`, Web `CompressionStream('deflate-raw')` / `DecompressionStream('deflate-raw')` with `STORE` fallback) running identically in Chromium/Edge, Tauri WebView2, and Node/Vitest without adding external registry dependencies. `cypcutDxfZipExportService.ts` and `stepUnfoldService.ts` standardize part filenames, normalize/verify both 6-layer CypCut and pure `Layer 0` DXF outputs across 3D STEP and 2D DXF (single & multi-part) sources, persist `bbox3DMm` and `sourceStepSha256` on `SheetMetalPartMeta`, and enforce `isWebGuestRestricted()` + `ensureStepQuotaAuthorized` against mid-session `Guest -> Trial` upgrades before invoking `getAppPlatform().dialogs.saveBinaryOutput`. `jobSheetPdfService.ts` extends `buildJobSheetPlan` (`0` commercial fields) with `bendingCards` and renders crisp A4 Landscape `jsPDF` vector Bending Instruction Cards (`Roboto-Regular` Vietnamese font, vector 3D isometric triangle/seam projection + raster fallback, vector 2D flat pattern with non-overlapping `B1..Bn` badges, V-die & air-bending tonnage table with multi-page continuation, and high-contrast shop floor safety badges).

**Tech Stack:** React 19, TypeScript 5.8, Material UI v7, `jsPDF` 4.2 (`Roboto-Regular` UTF-8 TTF), `dxf-parser`, Web `CompressionStream` / `DecompressionStream` (`deflate-raw`), Zustand 5, Vitest 4, Tauri v2, Windows WinRT `Windows.Data.Pdf.PdfDocument` (visual PDF page rasterization), Headless Microsoft Edge CDP E2E.

**Spec & Prior Milestone References:**
- [`docs/spec-step-sheet-metal-unfolding.md`](./spec-step-sheet-metal-unfolding.md) (Sections 1, 5.1, 5.2, 6 — Milestone 4)
- [`docs/plan-step-milestone3-inspector-ui-and-quota.md`](./plan-step-milestone3-inspector-ui-and-quota.md)
- [`docs/PROJECT_STATUS.md`](./PROJECT_STATUS.md)

---

## File Structure & Responsibility Map

### Created Files
- `smart-cut-quote/src/utils/zipArchive.ts` — Standards-compliant PKZIP (`DEFLATE` / `STORE`, IEEE CRC-32, UTF-8 EFS `0x0800`, collision-safe entry naming, zip-bomb-safe `extractZipArchive` verifier).
- `smart-cut-quote/src/utils/cypcutDxfCodec.ts` — Pure `AC1021` UTF-8 6-layer CypCut vs pure `Layer 0` DXF serializer/normalizer (preserving `LWPOLYLINE` vertex `bulge` `42`) & structural verifier (`verifyCypCutDxfStructure` checking 100% closed cutting contours & countersink `min D`), shared cycle-free across STEP and PartLibrary services.
- `smart-cut-quote/src/services/cypcutDxfZipExportService.ts` — Standardized CypCut filename builder (`buildStandardizedPartDxfFileName`), `resolvePartDxfContentForVariant` (honoring `editVersion`), guarded single-part `.DXF` exporter (`exportPartLibrarySingleDxfWithGuard`), and guarded batch `.ZIP` exporters (`exportStepAssemblyZipWithGuard` for `StepAssemblyInspectorModal` and `exportPartLibraryDxfZipWithGuard` for `PartLibrary`).
- `smart-cut-quote/src/__tests__/milestone4CypcutZipAndPdfCards.test.tsx` — Comprehensive automated Vitest suite verifying real `.ZIP` packing & unpacking (both `extractZipArchive` and third-party `JSZip`, plus CRC-32 tamper rejection & `LWPOLYLINE` bulge preservation), standardized filenames, Clean-Cut single-part fallback stripping, merged STEP metadata backfilling, 6-layer CypCut (`Layer 0` White closed 100%, `BEND_UP` Yellow, `BEND_DOWN` Green, `BEND_NOTE` Cyan, `COUNTERSINK_MARK` Magenta with `Layer 0` `min D`, `FORMING_MARK` Blue) vs pure `Layer 0` Clean Cut, closed-loop commercial locks (`Guest`/`PendingZalo` -> `SaasAuthGate`, mid-session `Guest -> Trial` quota enforcement across Modal, `PartLibrary` single & ZIP, and `nestingDxfExportService`, `Active` & Desktop `.EXE` full export), and `jobSheetPdfService` Bending Instruction Cards (`bbox3DMm`, `B1..Bn` table, `VẾ TRÁI/PHẢI`, concentric `CSK (TOP)` ring & legend symbol, `AUTO-RIP`, 2D DXF `BEND` fallback, multi-page >10-bend pagination, `0` price leaks, and writing real `.pdf` output to `debug_output/`).
- `smart-cut-quote/scripts/render-pdf-pages-winrt.ps1` — Non-destructive Windows WinRT `Windows.Data.Pdf.PdfDocument` helper rendering exported Workshop Job Sheet PDF pages from `debug_output/` into high-resolution `.png` files for visual inspection.

### Modified Files
- `packages/core/src/types/stepUnfold.ts` — Add `bbox3DMm?: { x: number; y: number; z: number }`, `sourceStepSha256?: string`, and `DxfExportVariant` type alias on `SheetMetalPartMeta` / contract exports.
- `smart-cut-quote/src/services/stepUnfoldService.ts` — Persist & backfill `bbox3DMm` & `sourceStepSha256` into `SheetMetalPartMeta` inside `buildAndMergeStepPartsIntoQuote`, track session-scoped authorized STEP SHA-256 keys (`ensureStepQuotaAuthorized` / `ensureMultipleStepQuotasAuthorized`), and upgrade `exportStepPartDxfWithGuard` with standardized part naming and `normalizeRawDxfToVariant` Clean-Cut fallback stripping.
- `smart-cut-quote/src/services/nestingDxfExportService.ts`, `smart-cut-quote/src/components/mini-cad/dxfFileSession.ts`, `smart-cut-quote/src/components/mini-cad/useCadFiles.ts`, & `smart-cut-quote/src/pages/MiniCad.tsx` — Enforce `ensureMultipleStepQuotasAuthorized` across all nested sheet `.DXF` exports (`exportActiveNestingSheetToDxf`, `exportAllNestingSheetsToFolder`, `exportCompositeNestingToDxf`, `prepareNestingSheetForMiniCad`) and MiniCAD `.DXF` exports (`exportCopy`, `exportForgiving`, `saveAs`, `saveDocument`) to close mid-session `Guest -> Trial` STEP quota bypasses across every `.DXF` gate.
- `smart-cut-quote/src/components/StepInspector/StepAssemblyInspectorModal.tsx` — Add **"Xuất ZIP trọn bộ file DXF"** button (`data-testid="step-inspector-export-zip-btn"`), wire `dxfVariant` (`DXF đủ đường chấn chuẩn CypCut` / `DXF sạch chỉ nét cắt`), pass `materialGroup`/`materialGrade`/`quantity` to single & ZIP DXF exports, and pass `fileSha256` into `buildAndMergeStepPartsIntoQuote`.
- `smart-cut-quote/src/pages/PartLibrary.tsx` & `smart-cut-quote/src/components/PartLibrary/MobilePartLibraryView.tsx` — Add CypCut/Clean-Cut variant selector (`data-testid="partlibrary-dxf-variant-select"`), per-part single `.DXF` export action (`partlibrary-export-dxf-btn-<id>` / `partlibrary-tablet-export-dxf-btn-<idx>`), and guarded **"Xuất ZIP các file DXF"** button (`data-testid="partlibrary-export-zip-btn"`) on Desktop (`>= 1024px`) and Tablet (`768–1023px`), surfacing `SaasAuthGate` in Guest/PendingZalo and `TrialLimitReachedDialog` on Trial quota overflow while preserving `0px` horizontal overflow across all 5 viewports.
- `smart-cut-quote/src/services/jobSheetPdfService.ts` — Extend `JobSheetPlan` with `bendingCards: JobSheetBendingCardPlan[]` (`0` price fields), add `generateJobSheetPdfBytes(options)`, and render A4 Landscape **"THẺ HƯỚNG DẪN CHẤN CNC"** pages for every part with `effectiveBendStrokes > 0` (3D Isometric vector/raster view + `D×R×C mm` check box, 2D flat pattern with `B1..Bn` badges + concentric `CSK` legend symbol, Press-Brake table with V-die & tonnage, `VẾ TRÁI / VẾ PHẢI` + `COUNTERSINK (TOP/BOTTOM)` + `AUTO-RIP` + DFM badges, and safe 2D DXF `BEND` fallback).
- `smart-cut-quote/scripts/verify-mobile-responsive-e2e.mjs` — Extend 5-viewport Headless Edge E2E to verify Guest lock on single `.DXF` & batch `.ZIP` buttons across `StepAssemblyInspectorModal` and `PartLibrary` (`768×900` & `1440×900`, `0px` overflow, `0` DOM price leaks).
- `docs/PROJECT_STATUS.md` — Document Milestone 4 completion, test counts, build metrics, and visual PDF verification artifacts.

---

## Task 1: Standards-Compliant PKZIP Archive Packer/Extractor & `SheetMetalPartMeta` Extensions

**Files:**
- Modify: `packages/core/src/types/stepUnfold.ts`
- Create: `smart-cut-quote/src/utils/zipArchive.ts`
- Test: `smart-cut-quote/src/__tests__/milestone4CypcutZipAndPdfCards.test.tsx`

- [x] **Step 1: Write failing tests for `buildZipArchive` / `extractZipArchive` and `SheetMetalPartMeta.bbox3DMm`**

```ts
it('packs and extracts UTF-8 Vietnamese filenames & multi-DXF payloads cleanly via PKZIP and third-party JSZip', async () => {
  const zipBytes = await buildZipArchive([
    { fileName: 'P1_Vách_Trái_2mm_Inox304_SL4_VeTrai_L_CypCut.dxf', content: '0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n' },
    { fileName: 'P1_Vách_Trái_2mm_Inox304_SL4_VeTrai_L_CypCut.dxf', content: '0\nSECTION\n2\nHEADER\n0\nENDSEC\n0\nEOF\n' },
  ]);
  expect(zipBytes[0]).toBe(0x50); // 'P'
  expect(zipBytes[1]).toBe(0x4b); // 'K'

  const entries = await extractZipArchive(zipBytes);
  expect(entries).toHaveLength(2);
  expect(entries[0].fileName).toBe('P1_Vách_Trái_2mm_Inox304_SL4_VeTrai_L_CypCut.dxf');
  expect(entries[1].fileName).toBe('P1_Vách_Trái_2mm_Inox304_SL4_VeTrai_L_CypCut_2.dxf');

  const jszip = await JSZip.loadAsync(zipBytes);
  expect(Object.keys(jszip.files)).toEqual(entries.map((e) => e.fileName));
});
```

- [x] **Step 2: Run `npx vitest run src/__tests__/milestone4CypcutZipAndPdfCards.test.tsx` and confirm RED**
  - Expected: FAIL (`Cannot find module '../utils/zipArchive'`).

- [x] **Step 3: Implement `packages/core/src/types/stepUnfold.ts` updates and `smart-cut-quote/src/utils/zipArchive.ts`**
  - Add `DxfExportVariant`, `bbox3DMm?: { x: number; y: number; z: number }`, and `sourceStepSha256?: string` to `SheetMetalPartMeta`.
  - Implement CRC-32 lookup table (`0xEDB88320`), `CompressionStream('deflate-raw')` / `DecompressionStream('deflate-raw')`, UTF-8 EFS bit `0x0800`, collision-safe filename deduplication, and `extractZipArchive` with CRC-32 + uncompressed byte verification.

- [x] **Step 4: Re-run `npx vitest run src/__tests__/milestone4CypcutZipAndPdfCards.test.tsx` and confirm GREEN**

---

## Task 2: Standardized CypCut / Clean-Cut `.DXF` & `.ZIP` Service + Mid-Session Quota Guard

**Files:**
- Create: `smart-cut-quote/src/services/cypcutDxfZipExportService.ts`
- Modify: `smart-cut-quote/src/services/stepUnfoldService.ts`
- Test: `smart-cut-quote/src/__tests__/milestone4CypcutZipAndPdfCards.test.tsx`

- [x] **Step 1: Write failing tests for standardized filenames, 6-layer CypCut vs `Layer 0` Clean Cut structural verification, Countersink `min D`, and Commercial/Trial guards**

```ts
it('packages real unfolded STEP parts (Assembly L/R + Countersink + Auto-Rip) into CypCut 6-layer ZIP and Clean-Cut Layer-0 ZIP with 100% closed contours and exact min D', async () => {
  // Unfolds assembly_multilevel_lr.step + countersink_plate.step + closed_box_autorip.step
  // Exports ZIP in 'cypcut_annotated' mode -> unpacks all .dxf files -> verifies 6 layers, ACI 7/2/3/4/6/5, 100% closed Layer 0 loops, CSK Layer 0 radius < COUNTERSINK_MARK radius
  // Exports ZIP in 'clean_cut_only' mode -> unpacks all .dxf files -> verifies ONLY Layer 0 exists, 0 BEND*/COUNTERSINK_MARK/FORMING_MARK entities, 100% closed loops
});

it('locks single & ZIP DXF exports in Guest/PendingZalo, prevents mid-session Guest->Trial 4-file quota bypass in both Modal and PartLibrary, and unlocks Active/Desktop', async () => {
  // Verifies Guest & PendingZalo open SaasAuthGate ('export_dxf') with 0 saveBinaryOutput calls
  // Verifies importing 4 STEP files in Guest -> pushing to PartLibrary -> logging into Trial -> exporting ZIP triggers TRIAL_DAILY_LIMIT on the 4th SHA-256
  // Verifies Paid Active & Desktop Tauri save .zip cleanly via dialogs.saveBinaryOutput
});
```

- [x] **Step 2: Run Vitest on `milestone4CypcutZipAndPdfCards.test.tsx` and confirm RED**

- [x] **Step 3: Implement `cypcutDxfZipExportService.ts` and update `stepUnfoldService.ts`**
  - Implement `buildStandardizedPartDxfFileName` encoding part code/name + thickness + material + BOM quantity (`SL<N>`) + chirality (`_VeTrai_L` / `_VePhai_R`) + variant (`_CypCut` / `_CleanCut`).
  - Implement `prepareDxfFileContentForExportVariant` supporting both 3D STEP parts (`annotatedDxfPath` / `cleanCutDxfPath` + fallback stripper) and 2D DXF parts (single & multi-part isolated contours, normalizing `IV_BEND`/`BEND` layers in CypCut mode and stripping non-cut layers in Clean-Cut mode).
  - Implement `verifyCypCutDxfStructure(dxfContent, expectedVariant)` checking `AC1021` layer colors/linetypes, `0` non-cutting entities in `clean_cut_only`, and `100%` closed loops on `Layer 0` (excluding explicit open louver slits).
  - Persist `bbox3DMm` and `sourceStepSha256` on `SheetMetalPartMeta` in `buildAndMergeStepPartsIntoQuote`, and enforce `ensureStepQuotaAuthorized` across all distinct `sourceStepSha256` values in `exportStepAssemblyZipWithGuard` and `exportPartLibraryDxfZipWithGuard`.

- [x] **Step 4: Re-run Vitest on `milestone4CypcutZipAndPdfCards.test.tsx` and confirm GREEN**

---

## Task 3: Wire Batch `.ZIP` & Single `.DXF` Controls into `StepAssemblyInspectorModal.tsx`, `PartLibrary.tsx`, & `MobilePartLibraryView.tsx`

**Files:**
- Modify: `smart-cut-quote/src/components/StepInspector/StepAssemblyInspectorModal.tsx`
- Modify: `smart-cut-quote/src/pages/PartLibrary.tsx`
- Modify: `smart-cut-quote/src/components/PartLibrary/MobilePartLibraryView.tsx`
- Test: `smart-cut-quote/src/__tests__/milestone4CypcutZipAndPdfCards.test.tsx`

- [x] **Step 1: Write failing UI integration tests for `StepAssemblyInspectorModal` and `PartLibrary` (`1440px` PC & `768px` Tablet) ZIP export**

```ts
it('renders CypCut/CleanCut mode selector and Xuất ZIP các file DXF in StepAssemblyInspectorModal and PartLibrary, locking Guest and exporting valid ZIP when authorized', async () => {
  // Renders StepAssemblyInspectorModal -> switches mode -> clicks step-inspector-export-zip-btn -> verifies saved .zip
  // Pushes parts to PartLibrary -> renders PartLibrary -> clicks partlibrary-export-zip-btn -> verifies saved .zip & standardized P1..Pn filenames
});
```

- [x] **Step 2: Run Vitest and confirm RED**

- [x] **Step 3: Implement UI controls in `StepAssemblyInspectorModal.tsx`, `PartLibrary.tsx`, and `MobilePartLibraryView.tsx`**
  - Update `StepAssemblyInspectorModal.tsx` with `step-inspector-export-zip-btn`, updated CypCut/Clean-Cut option labels, standardized single-part DXF context (`materialGroup`, `materialGrade`, `quantity`), and `fileSha256` forwarding into `buildAndMergeStepPartsIntoQuote`.
  - Update `PartLibrary.tsx` (PC) and `MobilePartLibraryView.tsx` (`isTablet`) with `partlibrary-dxf-variant-select` and `partlibrary-export-zip-btn` (showing `LockOutlinedIcon` in Guest/PendingZalo, invoking `exportPartLibraryDxfZipWithGuard`, and maintaining `0px` horizontal overflow).

- [x] **Step 4: Re-run Vitest and confirm GREEN**

---

## Task 4: Workshop Production Job Sheet PDF (`jobSheetPdfService.ts`) — `Bending Instruction Card` (`Thẻ Hướng Dẫn Chấn`)

**Files:**
- Modify: `smart-cut-quote/src/services/jobSheetPdfService.ts`
- Create: `smart-cut-quote/scripts/render-pdf-pages-winrt.ps1`
- Test: `smart-cut-quote/src/__tests__/milestone4CypcutZipAndPdfCards.test.tsx`

- [x] **Step 1: Write failing tests for `buildJobSheetPlan` (`bendingCards`, `0` price leaks) and `generateJobSheetPdfBytes` (3D STEP L/R + Countersink + Auto-Rip + DFM + 2D DXF `BEND` fallback + >12-bend pagination)**

```ts
it('generates Workshop Job Sheet PDF with Bending Instruction Cards (3D Isometric + DxRxC, 2D B1..Bn flat pattern + Press-Brake table, L/R + CSK + AUTO-RIP + DFM badges, 2D DXF fallback, and ZERO price leaks)', async () => {
  const { pdfBytes, plan, pageCount } = await generateJobSheetPdfBytes({
    files: workshopFiles, // STEP Left, STEP Right, STEP Countersink, STEP Auto-Rip, 2D DXF with BEND, Flat Plate (0 bends)
    nestingResult,
    quoteNumber: 'BG-2026-M4',
    clientName: 'Công ty Cơ Khí Chính Xác Việt Nhật',
  });
  expect(plan.bendingCards.map((c) => c.partCode)).not.toContain(flatPlateCode);
  expect(JSON.stringify(plan)).not.toMatch(/45000|180000|25000|VND|₫/);
  expect(String.fromCharCode(...pdfBytes.slice(0, 5))).toBe('%PDF-');
  expect(pageCount).toBeGreaterThanOrEqual(1 + plan.sheets.length + plan.bendingCards.length);
});
```

- [x] **Step 2: Run Vitest and confirm RED**

- [x] **Step 3: Implement `bendingCards` in `buildJobSheetPlan` and vector/raster `Bending Instruction Card` renderer in `jobSheetPdfService.ts` + `render-pdf-pages-winrt.ps1`**
  - Populate `JobSheetBendingCardPlan` for every selected part with effective bend strokes `> 0`:
    - Resolve V-die width (`resolveShopBendRule` or `8t`/`10t`), inner radius `Ri`, air-bending tonnage (`estimateAirBendingTonnage` fallback for 2D DXF bends), mirror partner `P`-code & quantity, countersink face side (`TOP`/`BOTTOM` parsed from `COUNTERSINK_MARK` texts when available), auto-rip seam count/length, and Vietnamese DFM warnings.
  - Render each Bending Instruction Card on A4 Landscape (`297 × 210 mm`, `Roboto-Regular` font):
    - Header bar + high-contrast warning badges (`VẾ TRÁI / VẾ PHẢI`, `AUTO-RIP`, `COUNTERSINK`, `KHÓA MẶT XƯỚC`).
    - Zone A (`68 mm`): 3D Isometric view (vector `<polygon>` + `#f43f5e` seam renderer for SVG data URLs + `doc.addImage` for PNG/JPEG + clean 2D DXF placeholder when absent) + `KT BAO HỘP SAU CHẤN (D×R×C): X × Y × Z mm` QC callout card.
    - Zone B (`92 mm`): Vector 2D flat pattern (`Layer 0` cut contours + holes + `COUNTERSINK_MARK` + `FORMING_MARK` + `B1..Bn` dashed/dash-dot bend lines + collision-nudged `B1..Bn` pill badges) + flat blank dimensions & legend.
    - Zone C (`107 mm`): Press-Brake table (`Mã | Chiều chấn | Góc | Ri / Cối V | Dài (mm) | Lực (T)`) with automatic continuation pages when `bendRows.length > 10`.
    - Bottom strip (`26 mm`): Wrapped Vietnamese DFM notes + Press-Brake operator QC sign-off box.
  - Create `smart-cut-quote/scripts/render-pdf-pages-winrt.ps1` to render the generated `.pdf` into `debug_output/milestone4-pdf-cards/page-*.png` via Windows WinRT `PdfDocument` for visual inspection.

- [x] **Step 4: Re-run Vitest, rasterize the exported PDF to `debug_output/milestone4-pdf-cards/`, and inspect every rendered page image visually**

---

## Task 5: 5-Viewport E2E Update, Full Regression & Clean Build Gate, and `PROJECT_STATUS.md`

**Files:**
- Modify: `smart-cut-quote/scripts/verify-mobile-responsive-e2e.mjs`
- Modify: `docs/PROJECT_STATUS.md`

- [x] **Step 1: Extend `verify-mobile-responsive-e2e.mjs` to assert Milestone 4 ZIP controls & Guest locks on `768×900` Tablet and `1440×900` Desktop (`0px` overflow, `0` DOM price leaks)**

- [x] **Step 2: Run the complete Verification Gate (`exit 0` across every check)**
  1. `npx tsc --noEmit` in `packages/core`, `smart-cut-quote` (`src` + `functions`), and `license-server`
  2. `$env:LEASE_SECONDS='300'; npx vitest run` in `license-server` (`0` D1 production writes)
  3. `npx vitest run --maxWorkers=2` in `smart-cut-quote` (all existing + Milestone 4 tests)
  4. `cargo test --lib` in `smart-cut-quote/src-tauri`
  5. Visual inspection of rendered PDF pages in `debug_output/milestone4-pdf-cards/*.png`
  6. `npm run build:no-obfuscate` (Desktop) & `npm run build:web` (Clean obfuscated Web bundle — `0` `console.log(` in `dist/assets/*.js`, `VITE_ALLOW_LOCALHOST_PREVIEW` unset on final `dist/`)
  7. 5-Viewport Real-Browser Headless Edge E2E (`verify-mobile-responsive-e2e.mjs` — `360×740`, `390×844`, `430×932`, `768×900`, `1440×900`)

- [x] **Step 3: Update `docs/PROJECT_STATUS.md` with Milestone 4 deliverables and verification evidence**
