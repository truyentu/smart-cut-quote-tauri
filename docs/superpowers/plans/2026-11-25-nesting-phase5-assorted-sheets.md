# Phase 5: Assorted Multi-Size Sheets & Remnant Nesting Plan (2026-11-25)

## Goal
Enable workshops to nest jobs across **mixed / irregular sheet dimensions and leftover remnants** (`SheetSpec` list with finite quantities + optional unlimited standard fallback), with **Remnant-First priority**, **Best-Fit Sheet Selection**, **1-click SQLite Remnant saving**, and a **3-tier Progressive Disclosure UI** on the Nesting page.

## Phase 5A — Rust Engine (`src-tauri` + `wasm`) & Core Types
1. **`multi_bin.rs`:**
   - Add `SheetSpec { id, label, width, height, quantity: Option<usize>, is_remnant: bool }`.
   - Extend `MultiBinConfig` with `sheets: Option<Vec<SheetSpec>>` and `allow_standard_fallback: Option<bool>`.
   - Extend `BinResult` with `sheet_id`, `sheet_label`, `is_remnant`, `usable_remnant_width`.
   - Extend `MultiBinResult` with `remnant_sheets_used`, `remnant_area_mm2`, `standard_area_mm2`, `usable_remnant_height`.
   - Update `finalize_multi_bin_metrics` to compute exact area-weighted overall utilization, per-sheet remnants, and `remnant_area_mm2` vs `standard_area_mm2` for heterogeneous sheet sizes.
2. **`json_compat.rs`:**
   - Add `rebuild_json_v2_with_demands_and_height(base_json_v2, remaining_demands, new_usable_height)` so `sparrow` can solve irregular polygon sheets with arbitrary heights (`920mm`, `1220mm`, `1500mm`, ...).
3. **`assorted_sheets.rs` (New Module):**
   - Auto-normalizes each `SheetSpec` so `width >= height` (user can enter `920×1220` or `1220×920` interchangeably).
   - Supports **both** fast `MaxRects` single-sheet probing (for rectilinear / pre-paired batches, `<20ms`) and `sparrow` irregular polygon solving (for curved/angled batches).
   - **Tier 1 (Remnant-First):** Evaluates feasible remnant sheets (`is_remnant == true`, `qty > 0`); accepts best remnant if `util >= 0.40` or it finishes all remaining items.
   - **Tier 2 (Best-Fit Mixed Stock Selection):** Evaluates feasible finite odd sheets + optional unlimited standard fallback; picks sheet minimizing waste / billable effective area (or maximizing net density when multiple sheets remain, with slight preference for finite in-stock odd sheets).
   - Supports **finite-stock capacity check** (`allow_standard_fallback = false`): cleanly stops when stock is exhausted and populates `unplaced_item_ids` + `status = "partial"`.
   - Renders heterogeneous-height **per-sheet SVGs** and **composite multi-sheet SVG** with cumulative X origins and green-shaded usable remnant regions.
   - Unit tests covering: remnant-first priority, finite-stock exhaustion reporting `unplaced_item_ids`, best-fit `1500mm` vs `1220mm` selection for `730mm` panels, and Part-in-Hole attachment across assorted sheets.
4. **`wasm/src/nesting.rs`:**
   - Keep WASM `MultiBinConfig`, `BinResult`, `MultiBinResult` schema in parity with `src-tauri`.

## Phase 5B — SQLite Remnant Loop & 3-Tier Progressive Disclosure UI
1. **`packages/core/src/database/remnantRepository.ts`:**
   - Lazy `CREATE TABLE IF NOT EXISTS material_remnants (...)` + CRUD (`getRemnantsForMaterial`, `saveMaterialRemnant`, `deleteMaterialRemnant`, `updateRemnantQuantity`).
2. **`packages/core/src/types/quote.ts` & `nestingService.ts`:**
   - Add `SheetSpec`, extended `BinResult`/`MultiBinResult`, and pass `assortedSheets` + `allowStandardFallback` into `runNestingWorkflow` / `runNestingWorkflowWithBatching`.
3. **`AssortedSheetsPanel.tsx` & `Nesting.tsx`:**
   - **Tier 1:** Default clean standard presets (`1220×2440`, `1500×3000`, `1500×6000`, `Dải 6m`) + compact `Dùng phôi lẻ / Đề-xê` toggle + saved-remnant notification banner.
   - **Tier 2:** Compact inline table (`Dài × Rộng`, `SL`, `Đề-xê / Tồn lẻ` chip toggle, delete, `+ Thêm tấm lẻ`, `Nạp đề-xê đã lưu`, `Tự bù khổ chuẩn (∞)` switch).
   - **Tier 3:** 1-click `+ Lưu làm đề-xê` button right next to `Tôn dư tái sử dụng`, rich sheet labels on Multi-Bin tabs (`TẤM 1 · Đề-xê 920×1220 (84%)`), and `Giảm giá phần đề-xê cho khách` pricing toggle in `Ảnh hưởng giá`.
