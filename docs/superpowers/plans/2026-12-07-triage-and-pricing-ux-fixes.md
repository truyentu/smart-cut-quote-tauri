# Implementation Plan: 4 CAD Triage, Material Assignment UX & Fabrication Pricing Fixes

**Date:** 2026-12-07  
**Approved Scope:** Fix 4 real-world workshop UX & domain clarity bugs reported from live screenshots (`bug3mm`, `ko_bao_error`, `gan_trung`, `tinh_gia`).

## 1. Triage Modal: Explain CAD Material Mismatch + 1-Click Detected Thickness Fallback (`bug3mm`)
- Add pure helper `describeCadMaterialMismatch(...)` in `src/components/DxfInspector/triageMaterialHelpers.ts` (exported & unit-tested):
  - Formats what was actually parsed from CAD notes (e.g., `Nhôm 5052 · dày 3 mm`).
  - Explains exact reason (`group_*_not_in_stock`, `thickness_*_not_in_stock`, `grade_*_not_in_stock`, `missing_thickness`, `missing_material_group`).
  - When `thicknessMm` was detected AND exists in the workshop's active default/available stock (e.g., `Thép thường A36 · 3 mm`), returns a 1-click `quickApplyFallback` option instead of forcing manual dropdown search.
- Render the detailed explanation and 1-click button (`data-testid="triage-quick-apply-thickness-btn"`) in `DwgDxfInspectorModal.tsx`.

## 2. Triage Modal: Missing Material/Thickness Warnings & Submit Guard (`ko_bao_error`)
- In `DwgDxfInspectorModal.tsx`:
  - Show a dedicated amber warning chip **`Thiếu độ dày / VL`** (`Missing Mat./Thk`) on any checked part row where `!hasCompleteMaterial(draft)` and `status !== 'needs_review'`.
  - Style the right-hand CAD Evidence Card in amber and display an explicit warning (`data-testid="triage-missing-material-warning"`) whenever `!hasCompleteMaterial(selectedDraft)`.
  - Highlight missing-material count in the footer (`⚠️ Còn N mã chưa có độ dày`).
  - On clicking `triage-push-to-quote-btn` while missing-material parts exist: auto-select the first missing part and display an inline confirmation guard (`data-testid="triage-missing-material-guard"`) allowing either fixing right away or explicitly confirming `"Vẫn đưa vào (chọn sau)"`.

## 3. Remove Upload ↔ PartLibrary Material Assignment Duplication (`gan_trung`)
- **FileUpload (`PartConfigurationPanel.tsx`, `SplitPreviewPanel.tsx`, `MultiPartPreviewContainer.tsx`, `SinglePartPreviewContainer.tsx`):**
  - Auto-persist complete material selections and quantity edits directly to `useQuoteStore` (with full `Material` spec fields).
  - Replace the redundant mandatory `Áp dụng cho part` button with a live `✓ Đã lưu` indicator (retaining `Áp dụng cho tất cả (N)` for 1-click bulk apply and compact `Part tiếp theo →` when navigating multi-part preview).
- **PartLibrary (`PartLibrary.tsx`):**
  - Auto-collapse the top bulk-material bar when all selected parts already have complete material & thickness; display a compact status line (`✓ Đã đủ vật liệu & độ dày`) with an optional `Đổi vật liệu hàng loạt` toggle button (`data-testid="partlibrary-bulk-toggle-btn"`).
  - Auto-expand the bulk bar in amber whenever selected parts are missing material/thickness, defaulting bulk apply to missing parts (`Gán cho N part thiếu`) with an option to apply to all checked parts.

## 4. Clarify PartLibrary Live Fabrication Pricing & Unify Step 2 → Step 3 CTA (`tinh_gia`)
- **Live Fabrication Calculation (`PartLibrary.tsx`):**
  - Auto-compute `unitFabricationCost`, `totalFabricationCost`, and `bendingCost` live whenever a part has a matched `MaterialStock` and whenever material/thickness/quantity/operations/bend strokes change (preserving manual `EditCostPanel` overrides until the user modifies that part's inputs; never leaking prices in Guest mode).
- **Clear Headers & Footer Disclosure (`vi.ts`, `en.ts`, `PartLibrary.tsx`):**
  - Rename & widen columns so text never truncates: **`Đơn giá gia công`** (`138px`) and **`Thành tiền gia công`** (`148px`).
  - Add clear footer disclosure explaining that Step 2 prices are **Fabrication Only** and **actual sheet material cost (including nesting skeleton/scrap)** is finalized in Step 3 (`Nesting`), plus display nested material summary pill if nesting has already been computed.
- **Single Unified Step 2 → Step 3 CTA (`PartLibrary.tsx`, `MobilePartLibraryView.tsx`, `workflowHints.ts`):**
  - Replace the confusing dual `TÍNH BÁO GIÁ` + `XEM BỐ TRÍ CẮT →` buttons with a single unified primary CTA (`data-testid="partlibrary-pc-calc-btn"`, label **`Xếp phôi & Tính vật tư`** / **`Nest & Price Material`**) that runs batched nesting, locks material & fabrication costs, and navigates directly to `/nesting`.

## 5. Verification Plan
- Unit tests for `describeCadMaterialMismatch` & missing-material guards.
- Component tests covering all 4 fixes (`DwgDxfInspectorModal`, `PartConfigurationPanel`, `PartLibrary`).
- Run `npx tsc --noEmit`, existing regression suites (`dwgDxfInspectorAndRouting`, `milestone1BendingUiAndAntiLeak`, `webGuestModeFlow`, `webMobileResponsive`, `workflowHints`, `SmartHintTooltip`), and `npm run build:web:plain`.
