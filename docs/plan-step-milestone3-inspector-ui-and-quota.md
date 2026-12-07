# STEP Sheet Metal Unfolding — Milestone 3 (`STEP 3D & Sheet Metal Inspector` UI + Commercial Guest/Trial Quota) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use brand-dev-kit:subagent-driven-development (recommended) or brand-dev-kit:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Deliver the complete Milestone 3 interactive `STEP 3D & Sheet Metal Inspector` workflow on Tablet & Desktop (`>= 768px`; hidden on Mobile `< 768px` like MiniCAD) and enforce the full Web SaaS commercial protection barrier (`Guest`/`PendingZalo` `<= 15 MB` 3D ↔ 2D preview + Nesting with `0` DOM price leaks & locked `.DXF` exports; `Trial` `3` STEP files/day idempotent by file SHA-256; `Paid Active` & Desktop `.EXE` unlimited with `<= 80 MB` Web WASM safety ceiling), pushing verified 2D unfolded blanks + `sheetMetalMeta` + `(canonicalGeometryHash, chirality)` deduplication seamlessly through `PartLibrary` → `Nesting` → `Summary`.

**Architecture:** `FileUpload.tsx` (`>= 768px`) routes `.step` / `.stp` files (via toolbar upload, `FileUploadButton`, native Tauri drop, or HTML5 drag-drop) through `authorizeAndUnfoldStepPath` in `stepUnfoldService.ts`, which validates size (`<= 15 MB` for Web Guest/PendingZalo, `<= 80 MB` for Web Trial/Active, `<= 250 MB` on Desktop `.EXE`) and `ISO-10303-21` header *before* atomically consuming `consumeWebTrialAction('step_import', 'step:<sha256>')` against `license-server` (`POST /saas/usage/consume`). Once unfolded by the Milestone 2 `SHSP` engine, `StepAssemblyInspectorModal.tsx` presents a 3-zone responsive CAD workspace: (1) Left categorized BOM tree auto-checking `flat_sheet` / `folded_sheet`, badging `left` / `right` mirror pairs, and graying out `solid_or_hardware`, `closed_tube_or_profile`, and `freeform_non_developable` (`v2`); (2) Center Split-View synchronizing `StepThreeGlbViewer.tsx` (`Three.js` `GLTFLoader` + `OrbitControls` rendering `preview.glb` PBR groups `BASE_SHEET`/`FLAT_FACE`, `BEND_ZONE`, `FORMING_ZONE`, `AUTO_RIP_SEAM`) with `StepFlatPattern2DViewer.tsx` (interactive CypCut 6-layer 2D blank preview); and (3) Right config panel for live Material + Vietnamese Shop Bend Deduction / `K-Factor` / `DIN 6935` re-unfolding, guarded `.DXF` export, and 1-click **"Đưa vào Báo giá"** into `PartLibrary` → `Nesting` → `Summary`.

**Tech Stack:** React 19, TypeScript 5.8, Material UI v7, Three.js `0.181` (`GLTFLoader`, `OrbitControls`, `EdgesGeometry`), `dxf-parser`, Zustand 5, Cloudflare Workers + Hono + Miniflare D1 (`@cloudflare/vitest-pool-workers`), Vitest 4, Headless Chromium/Edge CDP E2E.

**Spec & Prior Milestone References:**
- [`docs/spec-step-sheet-metal-unfolding.md`](./spec-step-sheet-metal-unfolding.md) (Sections 1, 2, 5.1, 6 — Milestone 3)
- [`docs/plan-step-milestone2-cpp-occt-shsp-engine.md`](./plan-step-milestone2-cpp-occt-shsp-engine.md)
- [`docs/PROJECT_STATUS.md`](./PROJECT_STATUS.md)

---

## File Structure & Responsibility Map

### Created Files
- `license-server/migrations/0006_step_import_quota.sql` — Backward-compatible D1 index migration (`idx_saas_usage_events_user_action` on `saas_usage_events(user_id, action, usage_date_vn)`) enabling fast daily & lifetime `step_import` queries across both D1 v5 and v6 schemas (`0` writes to live D1 production).
- `license-server/test/stepImportQuota.test.ts` — Miniflare Workers integration test suite verifying `step_import` (`3/day` UTC+7 limit, SHA-256 idempotency before & after reaching `3/3`, `PendingZalo` `403`, `Active` unlimited, cross-action isolation, and `hot_lead` promotion).
- `smart-cut-quote/src/components/StepInspector/glbSceneBuilder.ts` — Testable binary `.glb` header/material inspector and Three.js PBR scene styler (`BASE_SHEET`/`FLAT_FACE`, `BEND_ZONE`, `FORMING_ZONE`, `AUTO_RIP_SEAM`, `18°` CAD crease edges, camera fit, deterministic GPU disposal).
- `smart-cut-quote/src/components/StepInspector/StepThreeGlbViewer.tsx` — Interactive Three.js 3D folded part viewer (`GLTFLoader` + `OrbitControls`, bend/auto-rip highlight toggle, isometric reset, 3D bounding-box overlay, graceful SVG isometric fallback when WebGL is unavailable in headless/JSDOM).
- `smart-cut-quote/src/components/StepInspector/StepFlatPattern2DViewer.tsx` — Interactive 2D unfolded flat pattern viewer reading `annotated.dxf` / `clean_cut.dxf` with CypCut layer colors (`Layer 0`, `BEND_UP`, `BEND_DOWN`, `BEND_NOTE`, `COUNTERSINK_MARK`, `FORMING_MARK`), pan/zoom, layer filter toggle, and non-sheet explanation state.
- `smart-cut-quote/src/components/StepInspector/StepAssemblyInspectorModal.tsx` — Responsive (`>= 768px` Tablet & PC) 3-panel STEP Assembly Triage & Sheet Metal Inspector dialog (BOM Tree + 3D ↔ 2D Split-View + Live Material/Compensation Config + Guarded DXF Export + Push to Quote).
- `smart-cut-quote/src/__tests__/milestone3StepInspectorAndQuota.test.tsx` — End-to-end Vitest suite covering commercial guards (`Guest <= 15 MB`, `Trial 3/day` idempotency, `Web <= 80 MB`, `Active` & Desktop `.EXE` unlimited), BOM classification, GLB PBR material tags, live K-factor/Shop-table re-unfold, `(canonicalGeometryHash, chirality)` deduplication, `PartLibrary` → `Nesting` → `Summary` pipeline, `0` DOM price leaks in Guest, and Mobile `< 768px` hiding.

### Modified Files
- `license-server/src/lib/phone.ts` — Add `DAILY_TRIAL_STEP_IMPORT_LIMIT = 3`.
- `license-server/src/handlers/saas.ts` — Support `action = 'step_import'` (`limit = 3`, Vietnam-day-scoped `scopedKey = ${user_id}:step_import:${usageDateVn}:${rawKey}`) in `consumeUsageSaas`, `fetchDailyUsagePayload`, and `fetchSaasRow`.
- `license-server/src/handlers/crmLeads.ts` & `license-server/src/lib/telegram.ts` — Include `step_import` counters, CSV columns (`STEP 3D hôm nay`, `Tổng STEP 3D`), and hot-lead notification label.
- `packages/core/src/types/stepUnfold.ts` & `packages/core/src/types/quote.ts` — Add `hasDirectionalGrain?: boolean` and `cleanCutDxfPath?: string` on `SheetMetalPartMeta` and `NestingItemSource`.
- `packages/core/src/services/duplicateDetectionService.ts` — Support `data.files` alongside legacy `data.parts` in saved quote JSON blobs and add `findDuplicatePartsForFilesBatch` prioritizing `(canonicalGeometryHash, chirality)`.
- `smart-cut-quote/src/platform/types.ts`, `smart-cut-quote/src/platform/web/WebDialogService.ts`, `smart-cut-quote/src/platform/web/WebComputeService.ts`, `smart-cut-quote/src/platform/web/CloudSyncManager.ts` — Add `pickBrowserFiles` & `putSilentEntry`, store temporary `.step`/`.glb` under `vfs://temp-step/` excluded from `CloudSyncManager` uploads (`0` HTTP `413` wedge on `50–80 MB` STEP files).
- `smart-cut-quote/src/platform/web/saasApiClient.ts` — Add `'step_import'` to `SaasUsageAction` and `step_imports_used` / `step_imports_limit` to `SaasDailyUsageSummary`.
- `smart-cut-quote/src/services/webTrialUsageService.ts` — Extend `DisplayDailyUsage`, `resolveDisplayDailyUsage`, `TrialDailyLimitError`, and `consumeWebTrialAction` for `'step_import'` (`3/day` limit, `PendingZalo` preview bypass).
- `smart-cut-quote/src/services/webGuestMode.ts`, `smart-cut-quote/src/components/SaaS/SaasAuthGate.tsx`, `smart-cut-quote/src/components/SaaS/TrialLimitReachedDialog.tsx`, `smart-cut-quote/src/components/SaaS/SaasAccountDialog.tsx` — Add `'step_guest_limit'` prompt reason, dynamic `${used}/${limit}` dialog title & `'step_import'` copy (`zIndex: 1650`) in `TrialLimitReachedDialog`, and `STEP 3D X/3` counter in `SaasAccountDialog`.
- `smart-cut-quote/src/services/stepUnfoldService.ts` — Add `MAX_GUEST_STEP_BYTES` (`15 MB`), `StepCommercialGuardError`, `preflightAndStageWebStepBrowserFile` (pre-VFS size & `ISO-10303-21` slice check), `ensureStepQuotaAuthorized` (separating `fileSha256` from `quotaAuthorizedSha256` to prevent mid-modal `Guest -> Trial` quota bypass), `authorizeAndUnfoldStepPath`, `exportStepPartDxfWithGuard`, and `buildAndMergeStepPartsIntoQuote` (`(canonicalGeometryHash, chirality)` deduplication + `mirrorPartnerFileId` linking).
- `smart-cut-quote/src/components/FileList/FileUploadButton.tsx` & `smart-cut-quote/src/pages/FileUpload.tsx` — Enable `.step` / `.stp` selection and drag-drop on `>= 768px` with sequential multi-file `stepQueue` (`1/N`), pre-check Web file size before VFS ingestion, mount `StepAssemblyInspectorModal`, auto-close on `< 768px` resize, and keep `.STEP` hidden/blocked on Mobile `< 768px`.
- `smart-cut-quote/src/stores/quoteStore.ts`, `smart-cut-quote/src/pages/PartLibrary.tsx`, `smart-cut-quote/src/components/PartLibrary/MobilePartLibraryView.tsx`, `smart-cut-quote/src/components/FileList/FileListGrid.tsx`, `smart-cut-quote/src/services/nestingService.ts`, `smart-cut-quote/src/services/nestingDxfExportService.ts` — Add `replaceFilesAndResetCalculations` action to `quoteStore`, wire geometry-hash duplicate detection (skipped in Guest mode), render `3D STEP` / `Vế Trái (L)` / `Vế Phải (R)` / `Xẻ hàn` chips, prefer `cleanCutDxfPath` & exclude non-cutting sheet-metal layers (`BEND*`, `COUNTERSINK_MARK`, `FORMING_MARK`) during Nesting & CAM `.DXF` export, and enforce grain-locked `[0, 180]` orientations only when `hasDirectionalGrain` is active.
- `smart-cut-quote/scripts/verify-mobile-responsive-e2e.mjs` — Add real-browser STEP Inspector Guest/Tablet/Desktop E2E checks (`768×900` & `1440×900` modal overflow `0px`, locked `.DXF` export, Guest `0` price leak through Nesting & Summary, and `< 768px` hidden `.STEP` upload).
- `docs/PROJECT_STATUS.md` — Record Milestone 3 completion and full verification evidence.

---

## Task 1: `license-server` Daily Quota for `step_import` (`3 files/day` UTC+7, SHA-256 Idempotent)

**Files:**
- Create: `license-server/migrations/0006_step_import_quota.sql`
- Modify: `license-server/src/lib/phone.ts`
- Modify: `license-server/src/handlers/saas.ts`
- Modify: `license-server/src/handlers/crmLeads.ts`
- Modify: `license-server/src/lib/telegram.ts`
- Test: `license-server/test/stepImportQuota.test.ts`

- [x] **Step 1: Write failing Miniflare Workers test `license-server/test/stepImportQuota.test.ts`**
  - Verify `POST /saas/usage/consume` with `action: 'step_import'` and `idempotency_key: 'step:<64-hex>'`:
    - Rejects `PendingZalo` with `403 pending_zalo_verification`.
    - Allows 3 distinct SHA-256 STEP keys on `Trial` (`used: 1..3, limit: 3`), returning `step_imports_used` and `step_imports_limit: 3` in `daily_usage` and `/saas/me`.
    - Deduplicates repeated `step:<sha1>` calls (`200`, `deduplicated: true`) both *before* and *after* hitting `3/3` so changing K-Factor or Material on an already-opened STEP file never fails or double-charges.
    - Blocks a 4th distinct SHA-256 STEP key on the same Vietnam day with `429 daily_trial_limit_reached` (`action: 'step_import', used: 3, limit: 3`) and promotes `trial_active -> hot_lead`.
    - Allows unlimited distinct STEP files (`unlimited: true`) once upgraded to a paid `Active` license.

- [x] **Step 2: Run `npx vitest run test/stepImportQuota.test.ts` in `license-server` and confirm RED**
  - Expected: FAIL (`400 invalid_usage_action`).

- [x] **Step 3: Implement `0006_step_import_quota.sql`, `DAILY_TRIAL_STEP_IMPORT_LIMIT = 3`, and `saas.ts` / `crmLeads.ts` / `telegram.ts` updates**
  - Add `step_imports_used` & `total_step_imports` columns in `0006_step_import_quota.sql`.
  - Update `consumeUsageSaas` atomic `DB.batch` to count and cap `action = 'step_import'` at `3` for `Trial` while keeping `quote_create` (`5`) and `minicad_open` (`5`) independent.

- [x] **Step 4: Run full `npx vitest run` & `npx tsc --noEmit` in `license-server` and confirm GREEN**
  - Expected: 100% PASS across all existing + new `stepImportQuota.test.ts` suites (`0` writes to production D1).

---

## Task 2: Frontend Commercial Guards, `webTrialUsageService`, `duplicateDetectionService`, & `stepUnfoldService` Workflow

**Files:**
- Modify: `packages/core/src/services/duplicateDetectionService.ts`
- Modify: `smart-cut-quote/src/platform/web/saasApiClient.ts`
- Modify: `smart-cut-quote/src/services/webTrialUsageService.ts`
- Modify: `smart-cut-quote/src/services/webGuestMode.ts`
- Modify: `smart-cut-quote/src/components/SaaS/SaasAuthGate.tsx`
- Modify: `smart-cut-quote/src/components/SaaS/TrialLimitReachedDialog.tsx`
- Modify: `smart-cut-quote/src/components/SaaS/SaasAccountDialog.tsx`
- Modify: `smart-cut-quote/src/services/stepUnfoldService.ts`
- Modify: `smart-cut-quote/src/stores/quoteStore.ts`
- Test: `smart-cut-quote/src/__tests__/milestone3StepInspectorAndQuota.test.tsx` (service & quota unit tests)

- [x] **Step 1: Write failing Vitest tests for `authorizeAndUnfoldStepPath`, `exportStepPartDxfWithGuard`, `buildAndMergeStepPartsIntoQuote`, and `findDuplicatePartsForFilesBatch`**
  - Cover:
    1. Web `Guest` / `PendingZalo`: `<= 15 MB` `.step` unfolds with `0` `/saas/usage/consume` calls; `> 15 MB` `.step` opens `SaasAuthGate` (`reason: 'step_guest_limit'`) and throws `StepCommercialGuardError('GUEST_SIZE_LIMIT')` without running WASM.
    2. Web `Guest` / `PendingZalo`: `exportStepPartDxfWithGuard` opens `SaasAuthGate` (`reason: 'export_dxf'`) and never invokes `dialogs.saveTextOutput`.
    3. Web `Trial`: `> 80 MB` or corrupt non-`ISO-10303-21` file fails pre-flight *without* calling `/saas/usage/consume`; valid `.step` calls `consumeWebTrialAction('step_import', 'step:<sha256>')`; live re-unfold with `alreadyAuthorizedSha256` skips redundant network calls; 4th distinct file surfaces `TrialDailyLimitError` (`3/3`).
    4. Desktop `.EXE` (`tauri` mode) & Web `Active`: bypasses Trial cap (`0` quota errors).
    5. `buildAndMergeStepPartsIntoQuote` + `findDuplicatePartsForFilesBatch`: merges identical `(canonicalGeometryHash, chirality)` across distinct STEP imports by summing `quantity`, updates in-place when re-importing the same `(sourceStepFileName, stepSolidId)`, keeps `'left'` and `'right'` mirror partners separate with cross-linked `mirrorPartnerFileId`, and matches saved SQLite quotes storing `data.files`.

- [x] **Step 2: Run Vitest on the new test file and confirm RED**

- [x] **Step 3: Implement `duplicateDetectionService.ts`, `saasApiClient.ts`, `webTrialUsageService.ts`, SaaS dialogs, `stepUnfoldService.ts`, and `quoteStore.upsertStepUnfoldedFiles`**

- [x] **Step 4: Re-run Vitest and confirm GREEN**

---

## Task 3: `StepThreeGlbViewer`, `StepFlatPattern2DViewer`, & `StepAssemblyInspectorModal`

**Files:**
- Create: `smart-cut-quote/src/components/StepInspector/glbSceneBuilder.ts`
- Create: `smart-cut-quote/src/components/StepInspector/StepThreeGlbViewer.tsx`
- Create: `smart-cut-quote/src/components/StepInspector/StepFlatPattern2DViewer.tsx`
- Create: `smart-cut-quote/src/components/StepInspector/StepAssemblyInspectorModal.tsx`
- Test: `smart-cut-quote/src/__tests__/milestone3StepInspectorAndQuota.test.tsx` (UI & Split-View tests)

- [x] **Step 1: Write failing component tests in `milestone3StepInspectorAndQuota.test.tsx`**
  - Test rendering `StepAssemblyInspectorModal` with real unfolded output from `assembly_multilevel_lr.step` + `closed_box_autorip.step` + synthetic `freeform_non_developable` item:
    - Left BOM Tree auto-checks sheet-metal parts (`folded_sheet` / `flat_sheet`), shows `Vế Trái (L)` & `Vế Phải (R)` mirror badges, and renders `solid_or_hardware`, `closed_tube_or_profile`, and `freeform_non_developable` (`v2`) unchecked & disabled/grayed out.
    - `inspectGlbMaterialSummary` & `StepThreeGlbViewer` parse `preview.glb` PBR primitives (`BASE_SHEET`/`FLAT_FACE`, `BEND_ZONE`, `AUTO_RIP_SEAM`) and sync with `StepFlatPattern2DViewer` (`flatWidthMm × flatHeightMm`, `B1..Bn` bend groups).
    - Changing Bend Compensation from `Bảng trừ tôn xưởng VN` (`shop_bend_deduction`) to `K-Factor` (`k_factor`, e.g. `0.48`) and clicking `Tính trải lại` re-unfolds smoothly in-place and updates flat dimensions without losing BOM selection.
    - In Guest mode (`isWebGuestRestricted() === true`), clicking `.DXF` download opens auth modal without downloading, and the entire modal DOM contains `0` currency/price strings (`₫`, `VNĐ`, `$`).
    - Clicking `"Đưa N chi tiết vào Báo giá"` pushes only checked sheet-metal parts into `quoteStore` and navigates to `/library`.

- [x] **Step 2: Run Vitest and confirm RED**

- [x] **Step 3: Implement `glbSceneBuilder.ts`, `StepThreeGlbViewer.tsx`, `StepFlatPattern2DViewer.tsx`, and `StepAssemblyInspectorModal.tsx`**
  - Ensure responsive layout on both Tablet (`768–1099px`) and Desktop (`>= 1100px`) with `minWidth: 0` everywhere so horizontal overflow is strictly `0px`.

- [x] **Step 4: Re-run Vitest and confirm GREEN**

---

## Task 4: Wire `FileUpload.tsx`, `PartLibrary.tsx`, `MobilePartLibraryView.tsx`, `FileListGrid.tsx`, & `nestingService.ts`

**Files:**
- Modify: `smart-cut-quote/src/components/FileList/FileUploadButton.tsx`
- Modify: `smart-cut-quote/src/pages/FileUpload.tsx`
- Modify: `smart-cut-quote/src/pages/PartLibrary.tsx`
- Modify: `smart-cut-quote/src/components/PartLibrary/MobilePartLibraryView.tsx`
- Modify: `smart-cut-quote/src/components/FileList/FileListGrid.tsx`
- Modify: `smart-cut-quote/src/services/nestingService.ts`
- Test: `smart-cut-quote/src/__tests__/milestone3StepInspectorAndQuota.test.tsx` (Full workflow integration tests)

- [x] **Step 1: Write failing integration tests covering `FileUpload` (`>= 768px` vs `< 768px` Mobile) → `StepAssemblyInspectorModal` → `PartLibrary` → `Nesting` → `Summary` (including Guest zero-price-leak audit)**

- [x] **Step 2: Run Vitest and confirm RED**

- [x] **Step 3: Implement `FileUpload.tsx` (`>= 768px` STEP button + `FileUploadButton` `.step`/`.stp` routing + pre-ingest Web size guard + `< 768px` hiding & auto-close), `PartLibrary` / `MobilePartLibraryView` / `FileListGrid` STEP chirality & duplicate badges, and `nestingService.ts` grain-lock orientation handling**

- [x] **Step 4: Re-run Vitest and confirm GREEN**

---

## Task 5: Full Regression Gate, Builds, 5-Viewport Real-Browser Headless Edge E2E, & `PROJECT_STATUS.md`

**Files:**
- Modify: `smart-cut-quote/scripts/verify-mobile-responsive-e2e.mjs`
- Modify: `docs/PROJECT_STATUS.md`

- [x] **Step 1: Extend `verify-mobile-responsive-e2e.mjs` to test Milestone 3 in real Headless Microsoft Edge**
  - Verify `< 768px` (`360×740`, `390×844`, `430×932`) hides `.STEP` upload buttons (`0px` overflow).
  - Verify `768×900` (Tablet) and `1440×900` (Desktop) open `StepAssemblyInspectorModal` on real `assembly_multilevel_lr.step` (via WASM Worker + Three.js WebGL `preview.glb`), achieving `0px` horizontal overflow, locking `.DXF` download in Guest mode, pushing unfolded parts into `PartLibrary` → `Nesting` → `Summary` with `0` DOM price leaks and `0` JS errors.

- [x] **Step 2: Execute Complete Verification Gate (`exit 0` across every command)**
  1. `npx tsc --noEmit` in `packages/core`, `smart-cut-quote` (`src` + `functions`), and `license-server`
  2. `npx vitest run` in `license-server` (`0` D1 production writes)
  3. `npx vitest run --no-file-parallelism` in `smart-cut-quote`
  4. `cargo test --lib` in `smart-cut-quote/src-tauri`
  5. `npm run build:no-obfuscate` (Desktop) & `npm run build:web` (Clean production obfuscated Web build — `0` `console.log(` in `dist/assets/*.js`, `VITE_ALLOW_LOCALHOST_PREVIEW` unset on final `dist/`)
  6. 5-Viewport Real-Browser Headless Edge E2E (`verify-mobile-responsive-e2e.mjs`)

- [x] **Step 3: Update `docs/PROJECT_STATUS.md` with complete Milestone 3 verification metrics**
