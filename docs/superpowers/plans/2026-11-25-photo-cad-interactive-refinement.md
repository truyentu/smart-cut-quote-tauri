# Interactive CAD Overlay Refinement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use brand-dev-kit:subagent-driven-development (or coordinated swarm workers with strict disjoint file ownership) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Enable 60 FPS interactive post-auto manual refinement directly over the workshop photo inside `PhotoToCadModal` & `PhotoOverlayCanvas` — supporting ortho/G1-preserving Edge, Fillet-Radius, Vertex, Circle, and Slot Grips, Magnetic Sub-Pixel Edge Snap (`Alt` to bypass), `+ Thêm lỗ` / `Delete` hole, `Undo/Redo` (`Ctrl+Z`/`Ctrl+Y`) + `Khôi phục Auto`, and independent parametric `W`, `H`, `R`, `Ø`, `Slot L×W` overrides in the right inspector.

**Architecture:** Build a pure, deterministic geometry & magnetic-snap layer under `src/features/photo-to-cad/interactive/` (`cadGeometryEdit.ts`, `magneticEdgeSnap.ts`, `interactiveGrips.ts`) that decomposes closed `POLYLINE`s into canonical infinite edge lines + virtual corners + G1 fillet radii so dragging any edge offsets it parallel while preserving `90°` angles and re-trimming adjacent G1 fillets analytically from an immutable `mouseDown` snapshot (`baselinePrimitives`). Wire the grips, `+ Thêm lỗ` drag-create tool, `Delete` key, and magnetic snap highlight into `PhotoOverlayCanvas.tsx`, and wire per-item ref-backed `Undo/Redo/AutoReset` stacks + independent `W`, `H`, `R`, `Ø`, `Slot L×W` inputs into `PhotoToCadModal.tsx`.

**Tech Stack:** TypeScript 5.8, React 19, MUI v7, HTML5 Canvas 2D, CIE Lab Di Zenzo sub-pixel gradient caliper, Vitest 4 + `@testing-library/react`.

---

## File Structure & Strict Ownership Map

### Created Files (`smart-cut-quote-tauri/smart-cut-quote/`)
- `src/features/photo-to-cad/interactive/cadGeometryEdit.ts` — Virtual-corner + G1-fillet decomposition, parallel edge offset + G1 re-trim, fillet radius edit (`R -> 0` sharp collapse), sharp vertex move, datum-aligned independent `W`/`H` resize, circle & slot edits (with group sync), manual hole add/delete, and exact `recomputeCadReportAndDxf()`
- `src/features/photo-to-cad/interactive/magneticEdgeSnap.ts` — `< 0.2 ms` 1D Lab Di Zenzo gradient probe (`±8 px` capture window, 3-px transverse average, Devernay parabolic sub-pixel peak)
- `src/features/photo-to-cad/interactive/interactiveGrips.ts` — Grip generation (`edge-offset`, `fillet-radius`, `corner-vertex`, `circle-center`, `circle-rim`, `slot-center`, `slot-end`, `slot-side`), hit-testing, and stateless `applyGripDrag()` against `mouseDown` `baselinePrimitives`
- `src/features/photo-to-cad/__tests__/interactiveRefinement.test.ts` — Comprehensive unit tests for edge offset + G1 fillet preservation on rotated plates (`-3.2°`), fillet `R` edit & `R->0` collapse, independent `W`/`H` resize, circle/slot group sync, add/delete hole, exact `areaMm2`/`cutPerimeterMm` recomputation, and magnetic sub-pixel edge snap

### Modified Files (`smart-cut-quote-tauri/smart-cut-quote/`)
- `src/features/photo-to-cad/core/vision/subpixelEdges.ts` — Widen pitch-black charcoal bore guard slightly (`stats.partLab[0] < 24 && Lb < 26`) so WebView2 `libjpeg-turbo` decode of `001.jpg` also locks `hole-1` cleanly onto the `Ø30` upper rim while keeping `002.jpg` (`partLab[0] ≈ 37`) and `004.jpg` (`partLab[0] ≈ 34`) 100% unchanged
- `src/features/photo-to-cad/components/PhotoOverlayCanvas.tsx` — Add `✏️ Sửa viền`, `🧲 Hút mép`, `+ Thêm lỗ`, `🗑 Xóa`, `↶ Hoàn tác`, `↷`, `↺ Khôi phục Auto` toolbar controls; render & drag interactive grips at 60 FPS with yellow magnetic-snap highlight & live dimension pill; support click-drag hole creation & keyboard `Delete`/`Backspace`
- `src/features/photo-to-cad/components/PhotoToCadModal.tsx` — Ref-backed per-item `{ autoSnapshot, undoStack, redoStack }` history (`Ctrl+Z`/`Ctrl+Y`), `getSourceImage` ref getter (`0` typed arrays in React state!), editable `Rộng (W)` & `Cao (H)` inputs + manual scale confirmation unlock, editable outer `Góc bo R` rows, dual `Dài (L) × Rộng (W)` inputs for `SLOT` rows, and `Đồng bộ nhóm` toggle
- `src/features/photo-to-cad/__tests__/photoOverlayClickRegression.test.tsx` — Extend UI tests to cover interactive grip dragging, `+ Thêm lỗ`, `Delete`, and rapid click/pan safety

---

## Task 1: Pure Geometry Edit Engine, Magnetic Sub-Pixel Snap & Unit Tests (`@cv-fitter`)

**Files:**
- Create: `smart-cut-quote/src/features/photo-to-cad/interactive/cadGeometryEdit.ts`
- Create: `smart-cut-quote/src/features/photo-to-cad/interactive/magneticEdgeSnap.ts`
- Create: `smart-cut-quote/src/features/photo-to-cad/interactive/interactiveGrips.ts`
- Modify: `smart-cut-quote/src/features/photo-to-cad/core/vision/subpixelEdges.ts`
- Test: `smart-cut-quote/src/features/photo-to-cad/__tests__/interactiveRefinement.test.ts`

- [ ] **Step 1: Implement `cadGeometryEdit.ts`**
  - Export exact functions:
    - `inspectOuterPolylineCorners(poly: PolylinePrimitive): OuterFilletCornerInfo[]`
    - `offsetOuterPolylineEdge(poly: PolylinePrimitive, edgeVertexIndex: number, normalDeltaMm: number): PolylinePrimitive`
      - Identifies straight segment starting at `vertices[edgeVertexIndex]` (`|bulge| <= 1e-4`), finds neighboring straight segments `prevLine` (before any incoming fillet arc) and `nextLine` (after any outgoing fillet arc), shifts `currLine` along its outward normal by `normalDeltaMm` (clamped so remaining straight lengths stay `>= 1.0 mm`), intersects `prevLine ∩ shiftedCurrLine` and `shiftedCurrLine ∩ nextLine`, and recomputes exact G1 tangent points + `bulge` (`sign * tan(turnAngle / 4)`) for any adjacent fillet!
    - `setOuterPolylineCornerRadius(poly: PolylinePrimitive, cornerIndex: number, newRadiusMm: number): PolylinePrimitive`
      - Reconstructs virtual corner `C_k = L_in ∩ L_out` and turn angle `α`; if `newRadiusMm < 0.4`, collapses fillet to sharp single vertex `C_k` (`bulge: undefined`); if `newRadiusMm >= 0.4` (even on a previously sharp corner if user types `R > 0`, or on an existing fillet!), clamps `R` so tangent trim distance `R * tan(α/2)` stays `<= 0.85 * min(lenIn, lenOut)` and emits 2 tangent vertices with exact signed `bulge`!
    - `moveOuterPolylineSharpVertex(poly: PolylinePrimitive, vertexIndex: number, newPosMm: Point2D): PolylinePrimitive`
    - `resizeOuterDimensionsMm(primitives: readonly CadPrimitive[], report: TraceReport, target: { widthMm?: number; heightMm?: number }): CadPrimitive[]`
      - For `CIRCLE` outer: updates `r = 0.5 * (target.widthMm ?? target.heightMm ?? r*2)`.
      - For `POLYLINE` outer: rotates into upright datum frame (`-datumAngleDeg` around bbox center), scales virtual corner positions `(x, y)` independently by `(targetW / curW, targetH / curH)` while preserving existing fillet radii `R_k` (clamped safely to fit new edge lengths), rebuilds G1 tangent vertices, and rotates back by `+datumAngleDeg`! Leaves inner holes untouched in size!
    - `updateCircleFeature`, `updateSlotDimensions`, `addManualCircleHole`, `deleteInnerFeature`
    - `recomputeCadReportAndDxf(primitives: readonly CadPrimitive[], prevReport: TraceReport, dxfOptions?: DxfExportOptions): { primitives: CadPrimitive[]; report: TraceReport; dxfText: string }`
      - Computes exact upright `widthMm`, `heightMm` (rotating a copy by `-datumAngleDeg`), exact `bboxMm` in image-mm space, exact outer area (Green's theorem including circular arc `bulge` sector area `0.5 * R^2 * (θ - sin θ)`!), subtracts all circle (`π r^2`) and slot (`π r^2 + (L - 2r)*W`) areas for `areaMm2`, sums exact arc/line lengths for `cutPerimeterMm`, rebuilds `holes: HoleReportEntry[]` preserving `groupId`/`source`, and calls `writeCadDxf()`.

- [ ] **Step 2: Implement `magneticEdgeSnap.ts` & `interactiveGrips.ts`**
  - `probeMagneticEdgeSnap`: samples 3-px transverse Lab profile along `normalWorld` over `[-captureRadiusPx .. +captureRadiusPx]` (`default = 8 px`) in `image`, computes Di Zenzo gradient weighted by `exp(-0.5 * (offset / 5.5)^2)`, applies Devernay quadratic peak interpolation, returns `{ snapped: true, worldPointMm, normalOffsetMm, strength }` when peak `>= minStrength` (`6.0`).
  - `interactiveGrips.ts`: builds all grips for outer (`POLYLINE` edge midpoints, fillet arc midpoints, sharp vertices; `CIRCLE` center + 4 rim grips) and inner (`CIRCLE` center + 4 rim grips; `SLOT` center + 2 end grips + 2 side grips), performs zoom-aware hit-testing (`hitRadiusPx = 9`), and executes stateless `applyGripDrag()` from `baselinePrimitives`!

- [ ] **Step 3: Widen pitch-black bore guard in `subpixelEdges.ts` & run Vitest**
  - Update `isPitchBlackBore` in `src/features/photo-to-cad/core/vision/subpixelEdges.ts` from `stats.partLab[0] < 22 && Lb < 23` to `stats.partLab[0] < 24 && Lb < 26.5`.
  - Write & run `npx vitest run src/features/photo-to-cad/__tests__/interactiveRefinement.test.ts src/features/photo-to-cad/__tests__/photoCadMetrology.test.ts` (`100% PASS`).

---

## Task 2: Interactive Grips Canvas, Undo/Redo & Parametric Inspector UI (`@app-ui`)

**Files:**
- Modify: `smart-cut-quote/src/features/photo-to-cad/components/PhotoOverlayCanvas.tsx`
- Modify: `smart-cut-quote/src/features/photo-to-cad/components/PhotoToCadModal.tsx`
- Modify: `smart-cut-quote/src/features/photo-to-cad/__tests__/photoOverlayClickRegression.test.tsx`

- [ ] **Step 1: Upgrade `PhotoOverlayCanvas.tsx` with `Sửa viền`, `Hút mép`, `+ Thêm lỗ`, `Delete` & 60 FPS Grip Dragging**
  - Accept ref-backed `getSourceImage: () => RgbaImage | null` (NEVER pass `RgbaImage` directly as a prop!), `editMode: boolean`, `magneticSnap: boolean`, `addHoleMode: boolean`, `canUndo: boolean`, `canRedo: boolean`, `hasManualEdits: boolean`, `syncGroupHoles: boolean`, plus callbacks `onToggleEditMode`, `onToggleMagneticSnap`, `onToggleAddHoleMode`, `onPreviewPrimitives(prims)` (live 60 FPS drag update), `onCommitPrimitives(beforePrims, beforeReport, afterPrims)` (commits 1 atomic Undo step on `mouseUp`), `onDeleteSelectedHole()`, `onUndo()`, `onRedo()`, `onResetToAuto()`.
  - Render distinct, crisp CAD grips when `editMode === true`:
    - Edge Offset Grips: `#22d3ee` cyan pill/rect oriented along edge tangent
    - Fillet Radius Grips: `#f59e0b` amber diamond at arc midpoint
    - Sharp Corner Grips: `#f8fafc` white square with `#10b981` border
    - Circle/Slot Center Grips: `#38bdf8` crosshair disk; Rim/End/Side Grips: `#67e8f9` / `#e879f9` circles
    - When `snapped === true` during drag: highlight dragged primitive/grip in `#fbbf24` bright gold + show floating pill badge (`W 72.4 mm 🧲` / `Ø30.0 mm 🧲` / `R30.0 mm`)!
  - Support `+ Thêm lỗ`: `mouseDown` sets hole center, `mouseMove` drags radius (with magnetic snap!), `mouseUp` commits `addManualCircleHole` (minimum click without drag creates `Ø10.0 mm` hole).
  - Never read mutable `.current!` inside deferred `setState(prev => ...)` callbacks!

- [ ] **Step 2: Upgrade `PhotoToCadModal.tsx` with Per-Item Undo/Redo & Parametric `W`, `H`, `R`, `Ø`, `Slot L×W` Inputs**
  - Maintain `editHistoryMapRef = useRef<Map<string, { autoPrimitives: CadPrimitive[]; autoReport: TraceReport; undoStack: Array<{ primitives: CadPrimitive[]; report: TraceReport }>; redoStack: Array<{ primitives: CadPrimitive[]; report: TraceReport }> }>>(new Map())`.
  - Support keyboard shortcuts while modal is open (when focus is not inside `<input>`/`<select>`): `Ctrl+Z` -> Undo, `Ctrl+Y` / `Ctrl+Shift+Z` -> Redo, `Delete` / `Backspace` -> delete selected inner hole/slot.
  - In Card **3. Kết quả đo & Báo giá**:
    - Replace static `Rộng (W)` and `Cao (H)` text with live numeric inputs (`EditableMetricInput`): committing a new `W` or `H` calls `resizeOuterDimensionsMm` + `recomputeCadReportAndDxf` + pushes 1 Undo step! If `scaleStatus === 'estimated-uncalibrated'`, editing `W` or `H` (or clicking an inline `"✓ Xác nhận số đo hiện tại là chuẩn mm"` button when the user manually dragged edges to match known size) promotes `scaleStatus` to `'calibrated-manual'` so **"Thêm vào Báo giá"** unlocks cleanly!
    - If outer `POLYLINE` has fillet corners (`inspectOuterPolylineCorners`), render compact **`Góc bo biên ngoài (R)`** rows (`R1`, `R2`...) allowing direct numeric `R (mm)` override (`setOuterPolylineCornerRadius`).
    - Add **`Đồng bộ nhóm lỗ`** checkbox header above the holes table; for `SLOT` rows render **two numeric inputs `L` × `W` (`mm`)** (`updateSlotDimensions`), and for `CIRCLE` rows call `updateCircleFeature` (replacing the ad-hoc `holeOverrides` map with true unified `primitives` + `recomputeCadReportAndDxf` state so Grips, Numeric Inputs, Undo/Redo, Quote export, and MiniCAD export all share 1 single source of truth!).

- [ ] **Step 3: Update & expand `photoOverlayClickRegression.test.tsx`**
  - Test rapid click/pan, Grip drag (`edge-offset` & `circle-rim`), and `+ Thêm lỗ` creation without throwing in React 19.

---

## Task 3: Full Verification & Build Check (`@verifier` — Keep Live `:1420` & `smart-cut-quote.exe` Running!)

- [ ] **Step 1: Run full SmartCut Quote automated gates**
  - `npx tsc --noEmit` -> `exit 0`
  - `npx vitest run` -> `100% PASS` across ALL `87+` suites (`1,020+` tests)
  - `npm run build` (`tsc && vite build && node scripts/obfuscate.mjs`) -> `exit 0`
  - **IMPORTANT:** Do NOT stop port `:1420` or kill `smart-cut-quote.exe` — the user's live desktop SmartCut Quote app is connected to `localhost:1420` via Vite HMR!
