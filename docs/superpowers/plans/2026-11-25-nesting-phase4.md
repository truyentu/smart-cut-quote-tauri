# Nesting Engine Upgrade — Phase 4 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use `brand-dev-kit:executing-plans` or `brand-dev-kit:verification-before-completion` to execute and verify every task with concrete test/benchmark evidence.

**Goal:** Deliver **Phase 4 (Hybrid Rectilinear / Guillotine & Co-Edge Packer + Pairwise Concave/Symmetric Polygon Clustering)** across Desktop Tauri Rust (`src-tauri`), Web WASM (`wasm`), and React UI (`@smart-cut/core` + `smart-cut-quote`) so rectilinear & L-bracket enclosure orders solve in `< 50 ms` with grid-aligned Common-Line cutting, Usable Remnant optimization, and zero regression on irregular polygon batches.

**Architecture:**
1. **`pair_cluster.rs` (Geometry Classifier & Collision-Free Pairwise Interlocker):**
   - Classifies each item's outer contour (`rectangularity`, `convex_hull_fill`, `is_orthogonal`, rotation permissions).
   - Uses `jagua-rs v2.0` `Importer` + `CDEngine` (`with_min_item_separation`) + radial binary search + coordinate descent to discover tight 2-copy interlocking poses (`0°+180°` centrosymmetric and `0°+0°` pocket nesting, never reflecting `reflected=false`).
   - Produces:
     - `RectPairModule`s (`pair_bbox_fill >= 1.15 * single_bbox_fill`) for rectilinear packing (e.g., two `320x240` L-brackets interlock into one `406x240` rectangular block, jumping from `49.5%` to `78.1%` bbox density).
     - `SparrowSuperItem`s (`pair_hull_fill >= 0.96`) for solid triangle/wedge parallelograms in `sparrow`.
2. **`rect_packer.rs` (Multi-Heuristic MaxRects + Strip Binary Search + Co-Edge Detector):**
   - Exact expanded-rectangle isomorphism guaranteeing `>= effective_separation` between items and `>= max(effective_separation, sheet_margin)` to sheet borders.
   - Evaluates 5 placement rules (`BestShortSideFit`, `BestAreaFit`, `BestLongSideFit`, `BottomLeft`, `ContactPoint` Co-Edge maximizer) × 8 sort/grouped orderings + post-placement left/down compaction, selecting the strict winner under `BinPackingWithLeftovers` (`unplaced_count`, `total_sheets`, `effective_sheets`, `strip_width`, `-co_edge_length_mm`).
   - Computes exact collinear Common-Line (`shared_cut_length_mm`) across placed outer segments.
3. **Hybrid Portfolio Router (`mod.rs`, `wasm/src/nesting.rs`):**
   - Runs after Phase 3 (`pre_nest_parts_in_holes`).
   - Routes high-orthogonal, high-effective-bbox-fill jobs (`ortho_area_ratio >= 0.85` and `effective_bbox_fill >= 0.85`) to `rect_packer`; fast-returns when `effective_bbox_fill >= 0.92` or `Quick` mode, and competitively races against `sparrow` otherwise so results are **strictly never worse** than `sparrow`.

---

## File Map

- **Create:** `smart-cut-quote/src-tauri/src/nesting_engine/pair_cluster.rs`
- **Create:** `smart-cut-quote/src-tauri/src/nesting_engine/rect_packer.rs`
- **Modify:** `smart-cut-quote/src-tauri/src/nesting_engine/mod.rs`
- **Modify:** `smart-cut-quote/src-tauri/src/nesting_engine/serializer.rs`
- **Modify:** `smart-cut-quote/src-tauri/src/bin/nesting_bench.rs`
- **Modify:** `wasm/src/nesting.rs`
- **Modify:** `packages/core/src/types/quote.ts`
- **Modify:** `smart-cut-quote/src/services/nestingService.ts`
- **Modify:** `smart-cut-quote/src/pages/Nesting.tsx`
- **Modify:** `smart-cut-quote/src/i18n/locales/en.ts` & `vi.ts`
- **Modify:** `smart-cut-quote/src/services/__tests__/laserTechAndHoleInjector.test.ts`
- **Modify:** `docs/research-nesting-upgrade.md`

---

## Verification Gates

1. `cargo test --release --lib nesting_engine` — all Phase 1–4 unit tests pass (`pair_cluster` L-bracket & triangle interlocking, `rect_packer` multi-sheet remnant & co-edge detection, hybrid router `0` boundary drops).
2. `cargo run --release --bin nesting-bench -- --label phase4-hybrid --time-limit 3 --rotation-mode auto --out ../../debug_output/nesting-bench/after-phase4.json` — 100% placement across all 4 fixtures × 5 seeds, dramatic width/remnant/speed gain on `case3_multi_sheet_enclosure`, zero regression on `case1`/`case2`/`case4`.
3. `cargo check` in `wasm/` — zero compilation errors.
4. `npx tsc --noEmit` & `npx vitest run` in `smart-cut-quote/` — zero TS errors, all Vitest tests pass.
