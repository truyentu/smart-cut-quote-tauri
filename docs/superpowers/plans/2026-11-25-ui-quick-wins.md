# Quick Wins UI Workflow Upgrade Plan (2026-11-25)

## Goal
Eliminate high-friction repetitive clicks, numeric input quirks, broken/missing stage navigation, and SVG viewport misalignment discovered during the live 10-DXF End-to-End Computer Use session, then verify the upgraded UX live on the exact same 10 DXF files.

## Scope
1. **Numeric Draft Input Helper (`src/utils/numericInputDraft.ts` + unit tests):**
   - Allow clearing numeric fields (`""`) while typing without snapping `"1"` -> `"13"` or `"6000"` -> `"01220"`.
   - Strip leading zeros cleanly on edit and clamp to `[min, max]` fallback on `blur`.
2. **Upload Page (`/upload` — `SinglePartPreviewContainer.tsx`, `PartConfigurationPanel.tsx`, `FileUpload.tsx`):**
   - Carry forward the last selected material (`group / grade / thickness`) when advancing to an unconfigured part instead of resetting to `undefined`.
   - Populate full `DxfFile.material` spec object when applying on `/upload`.
   - Add 1-click **"Áp dụng cho tất cả" (`Apply to All`)** button on `PartConfigurationPanel` to assign the chosen material to all uploaded parts at once.
   - Add visible **"Tiếp tục →"** button on `/upload` navigating directly to `/library` (replacing dead `_handleNext('/healing')`).
3. **Part Library Page (`/library` — `PartLibrary.tsx`):**
   - Add a **Bulk Material Apply Bar** for selected rows (`Nhóm / Mác / Độ dày` + `Áp dụng cho N part đã chọn`).
   - Render inline single-click editable quantity inputs using draft string state so editing random quantities across 10 parts requires no double-click cell mode.
   - Keep `calculationSuccess` alert visible with direct action buttons (`Xem bố trí cắt →`, `Tổng kết báo giá →`) and add bottom `Quay lại / Tiếp tục →` navigation buttons.
4. **Nesting Page & SVG Viewer (`/nesting` — `Nesting.tsx`, `SvgViewer.tsx`):**
   - Fix broken `handleBack` route from `/config` to `/library`.
   - Add 1-click **Standard Sheet Presets** (`1220×2440`, `1500×3000`, `1500×6000`) that set `stripHeight`, `sheetWidth`, and `enableMultiBin = true` in a single click.
   - Make left controls panel scrollable (`overflowY: 'auto'`) so bottom `QUAY LẠI / TIẾP TỤC →` buttons stay visible inside the viewport without page scrolling.
   - Fix `SvgViewer` flex container & `<svg>` sizing so both full-strip and per-sheet (`TẤM 1`, `TẤM 2`, ...) SVGs center and auto-fit cleanly.
