# Milestone 4 (`CAD-ANNOTATE-BLOCKS-PLOT-B01`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Follow `docs/approved/CAD-ANNOTATE-BLOCKS-PLOT/B01/SPEC.md` and `docs/plans/2026-11-24-mini-cad-5packs-master-plan.md`. Never delete files. Preserve all existing M1–M3 + MVP unit tests.

**Goal:** Implement all 7 approved Annotations, Blocks, Purge & Plot contracts (`F-TEXT-MTEXT-UNICODE`, `F-DIMENSIONS-2D`, `F-MLEADER-CALLOUT`, `F-HATCH-ISLANDS`, `F-BLOCK-INSERT-EXPLODE`, `F-PURGE-UNITS`, `F-PLOT-EXPORTPDF`).

**Architecture:** Full UTF-8 Vietnamese `TEXT`/`MTEXT` (`[NON-CUT]` vs `[ETCH-MARK]`), metric `ISO-25` 2D dimensions (`DLI`, `DAL`, `DRA`, `DDI`, `DAN`, `DOR`), `MLEADER` callouts, island-aware `HATCH` (`ANSI31`, `ANSI32`, `SOLID`, OSNAP-ignored), named `BLOCK`/`INSERT`/`EXPLODE` with Layer `0` inheritance, safe `PURGE` & `UNITS` (`Inch → mm ×25.4`), and non-mutating `jsPDF` vector `PLOT / EXPORTPDF` composer.

**Tech Stack:** TypeScript, React 19, React-Konva, jsPDF 3, Zustand, Vitest.

---

### Task 1: Unicode Text/MText, Metric `ISO-25` Dimensions, MLeader & Island-Aware Hatch (`Worker: m4-annotate-hatch`)

**Exclusive File Ownership:**
- Create: `smart-cut-quote/src/components/mini-cad/annotationEngine.ts`
- Create: `smart-cut-quote/src/components/mini-cad/hatchEngine.ts`
- Create: `smart-cut-quote/src/components/mini-cad/AnnotationPanel.tsx`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/annotations2d.test.ts`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/hatchIslands.test.ts`

- [ ] **Step 1: Implement `annotationEngine.ts` (`F-TEXT-MTEXT-UNICODE`, `F-DIMENSIONS-2D`, `F-MLEADER-CALLOUT`)**
  - `TEXT` (`DT`) & `MTEXT` (`MT` / `T` with `width > 1 mm`): height `0.1 <= h <= 1e5 mm`, rotation `∠θ°`, justification (`left`, `center`, `right`, `middle`), full Vietnamese UTF-8 diacritics, whitespace-only rejection; CNC intent `[ETCH-MARK]` on `ETCH` layer vs `[NON-CUT]` on `NOTE`/`DIM`/other annotation layers.
  - `DIMENSIONS` (`ISO-25` metric `[NON-CUT]` on `DIM`): `DIMLINEAR (DLI)`, `DIMALIGNED (DAL)`, `DIMRADIUS (DRA)`, `DIMDIAMETER (DDI)`, `DIMANGULAR (DAN)`, `DIMORDINATE (DOR)` formatted to active `UNITS` precision; computes extension lines, dimension lines, arrows, and label position.
  - `MLEADER (MLD)`: `arrowTip P1` (`||P2 - P1|| > 1e-7`) → `landing P2` → horizontal shoulder + non-empty Unicode note on `[NON-CUT]`.
- [ ] **Step 2: Implement `hatchEngine.ts` (`F-HATCH-ISLANDS`)**
  - Accepts closed outer contour (`POLYLINE`, `CIRCLE`, `ELLIPSE`, or closed loop) and automatically detects/subtracts enclosed interior closed islands (holes, slots, cutouts).
  - Generates clipped hatch line segments for `ANSI31` (`45°`), `ANSI32` (double-line steel), and `evenodd` compound polygon paths for `SOLID`, with `Scale > 0.05` and `Angle θ°`. Tagged `[NON-CUT]` and ignored by default in `pointSnap`.
- [ ] **Step 3: Implement `AnnotationPanel.tsx` & unit tests (`annotations2d.test.ts`, `hatchIslands.test.ts`).**

---

### Task 2: Block Definitions/Insert/Explode, Safe Purge & Units (`×25.4`), and Vector PDF Plot (`Worker: m4-blocks-purge-plot`)

**Exclusive File Ownership:**
- Create: `smart-cut-quote/src/components/mini-cad/blockEngine.ts`
- Create: `smart-cut-quote/src/components/mini-cad/BlockDialog.tsx`
- Create: `smart-cut-quote/src/components/mini-cad/purgeUnitsEngine.ts`
- Create: `smart-cut-quote/src/components/mini-cad/PurgeUnitsModal.tsx`
- Create: `smart-cut-quote/src/components/mini-cad/plotPdfComposer.ts`
- Create: `smart-cut-quote/src/components/mini-cad/PlotModal.tsx`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/blocksPurgeUnits.test.ts`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/plotExportPdf.test.ts`

- [ ] **Step 1: Implement `blockEngine.ts` & `BlockDialog.tsx` (`F-BLOCK-INSERT-EXPLODE`)**
  - `BLOCK (B)`: validates unique name `[A-Za-z0-9_-]{1,64}`, `Base Point (bx, by)`, `1..N` unlocked entities; supports `Convert to Block`, `Retain`, or `Delete` in 1 Undo step (stored in `CadAuxDocument.blocks`).
  - `INSERT (I)`: places `INSERT` reference at `(x, y)` with `Scale > 1e-4` and `Rotation ∠θ°`.
  - `EXPLODE (X)` on `INSERT`: decomposes into transformed constituent primitives, resolving Layer `0` primitives onto the `INSERT`'s layer and `ByBlock` styles onto the `INSERT`'s style per AutoCAD rules!
- [ ] **Step 2: Implement `purgeUnitsEngine.ts` & `PurgeUnitsModal.tsx` (`F-PURGE-UNITS`)**
  - `PURGE (PU)`: scans unreferenced layers (protecting `0`, `Defpoints`, `currentLayer`, and layers referenced inside `entities` or `blocks`) and unreferenced block definitions (zero `INSERT`s); dry-run list + 1-Undo `Purge Checked` (no-op if empty).
  - `UNITS (UN)`: configures unit tag (`mm`, `inch`, `unitless`) & precision (`0..4`) + explicit **Convert Imperial `Inch → mm (×25.4)`** scaling all unlocked model entities and block definitions by `25.4` in 1 atomic Undo step.
- [ ] **Step 3: Implement `plotPdfComposer.ts` & `PlotModal.tsx` (`F-PLOT-EXPORTPDF`)**
  - `PLOT (Ctrl+P)` / `EXPORTPDF`: `A4 (297×210 mm)` / `A3 (420×297 mm)`, `Landscape` / `Portrait`, `Extents` / `Window`, `Fit` or exact `1:1` / `1:2` / `2:1`, `Monochrome` vs `Layer Colors`.
  - Renders crisp vector geometry/text/dimensions/hatches/blocks into both live SVG sheet preview and real vector PDF bytes via `jsPDF` without ever mutating `entities`, `dirty`, or `Redo`!
- [ ] **Step 4: Write unit tests (`blocksPurgeUnits.test.ts`, `plotExportPdf.test.ts`) and verify with Vitest.**

---

### Task 3: Pack 4 Rendering, Modals & Session Integration (`Worker: m4-integrator`)

**Exclusive File Ownership:**
- Modify: `smart-cut-quote/src/components/mini-cad/CadEntityView.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/pointerSelection.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/session.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/MiniCadCanvas.tsx`
- Modify: `smart-cut-quote/src/pages/MiniCad.tsx`
- Modify: `smart-cut-quote/src/pages/MiniCad.css`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/annotateBlocksPlotIntegration.test.tsx`

- [ ] **Step 1: Render `TEXT`, `MTEXT`, `DIMENSION`, `MLEADER`, `HATCH` (`evenodd` island exclusion & hatch strokes), and `INSERT` block instances in `CadEntityView.tsx` and update `pointerSelection.ts`.**
- [ ] **Step 2: Enable Ribbon `Text`, `Dimension`, `MLeader`, `Hatch`, `Block / Insert`, `Purge / Units`, `Plot PDF` buttons, `Ctrl+P` shortcut, and all Pack 4 command aliases in `session.ts` and `MiniCad.tsx`.**
- [ ] **Step 3: Write `annotateBlocksPlotIntegration.test.tsx` and run full `vitest`, `tsc --noEmit`, and `npm run build:no-obfuscate`.**
