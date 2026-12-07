# Milestone 3 (`CAD-PATTERN-DRAW-B01`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Follow `docs/approved/CAD-PATTERN-DRAW/B01/SPEC.md` and `docs/plans/2026-11-24-mini-cad-5packs-master-plan.md`. Never delete files. Preserve all existing M1–M2 + MVP unit tests.

**Goal:** Implement all 7 approved Pattern & Extended Draw contracts (`F-ARRAY-RECT`, `F-ARRAY-POLAR`, `F-POLYGON-REGULAR`, `F-ELLIPSE-ANALYTIC`, `F-SPLINE-FIT-CV`, `F-PLINE-ARC-SLOT`, `F-XLINE-RAY-CONSTRUCT`).

**Architecture:** Non-associative rectangular/polar array generators, regular polygon & sheet-metal slot builders, DXF-normalized analytic ellipses, cubic Fit/CV splines, interactive `PLINE` Line/Arc authoring, and `[NON-CUT]` infinite `XLINE`/`RAY` construction lines with `XLINE → RAY → LINE` trim promotion.

**Tech Stack:** TypeScript, React 19, React-Konva, Zustand, Vitest.

---

### Task 1: Rectangular/Polar Arrays, Regular Polygons, `PLINE` Arc Mode & Sheet-Metal `SLOT` (`Worker: m3-arrays-polygon-slot`)

**Exclusive File Ownership:**
- Create: `smart-cut-quote/src/components/mini-cad/arrayPatterns.ts`
- Create: `smart-cut-quote/src/components/mini-cad/polygonSlotGeometry.ts`
- Create: `smart-cut-quote/src/components/mini-cad/PatternDrawPanel.tsx`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/arrayPatterns.test.ts`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/polygonSlot.test.ts`

- [ ] **Step 1: Implement `arrayPatterns.ts` (`F-ARRAY-RECT` & `F-ARRAY-POLAR`)**
  - `ARRAYRECT`: `1..N` unlocked finite entities (rejects locked/hidden/`XLINE`/`RAY`), `Columns >= 1`, `Rows >= 1`, `2 <= Columns * Rows <= 1000`, signed `ΔX, ΔY` (`> 1e-7 mm` when count > 1, within `±1e6 mm`); generates `(Cols * Rows - 1)` independent clones preserving `layer`, `color`, `lineType`, `lineWeight`, and `bulge` in 1 Undo step.
  - `ARRAYPOLAR`: `Center (cx, cy)`, `Items ∈ [2, 360]`, `Fill Angle ∈ [-360°, 360°]` (`|Fill| >= 1°`), `Rotate Items` ON/OFF; exact step `Fill / N` when `|Fill| == 360°` vs `Fill / (N - 1)` when `|Fill| < 360°`; supports `LINE`, `CIRCLE`, `ARC`, bulged `POLYLINE`, `ELLIPSE`, `SPLINE`.
- [ ] **Step 2: Implement `polygonSlotGeometry.ts` (`F-POLYGON-REGULAR` & `F-PLINE-ARC-SLOT`)**
  - `POLYGON (POL)`: `Sides N ∈ [3, 1024]` (default `6`), `Inscribed (I)`, `Circumscribed (C — AF = 2 * R_af, R_v = R_af / cos(π/N))`, and `2-Point Edge (E)` emitting closed `POLYLINE`.
  - `PLINE` Line/Arc (`A`/`L`) sub-mode helper computing tangent/direction arc `bulge = tan(Δθ / 4)` with `Undo` (`U`) and `Close` (`C`).
  - `SLOT` helper: `Center (cx, cy)`, `Center-to-Center L_cc >= 1e-7` (or `Overall Length L_all = L_cc + W > W`), `Width W > 1e-7`, `Angle θ°` → 4-vertex closed `POLYLINE` with alternating `bulge = 0` and `bulge = +1` semicircular caps.
- [ ] **Step 3: Implement `PatternDrawPanel.tsx` & unit tests (`arrayPatterns.test.ts`, `polygonSlot.test.ts`).**

---

### Task 2: Analytic DXF Ellipse, Cubic Fit/CV Spline & Infinite `XLINE`/`RAY` Construction (`Worker: m3-ellipse-spline-xline`)

**Exclusive File Ownership:**
- Create: `smart-cut-quote/src/components/mini-cad/ellipseSplineGeometry.ts`
- Create: `smart-cut-quote/src/components/mini-cad/xlineRayGeometry.ts`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/ellipseSpline.test.ts`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/xlineRay.test.ts`

- [ ] **Step 1: Implement `ellipseSplineGeometry.ts` (`F-ELLIPSE-ANALYTIC` & `F-SPLINE-FIT-CV`)**
  - `ELLIPSE (EL)`: `Center` & `Axis-End` modes + optional elliptical arc `[startParam, endParam]`; normalizes `majorAxis` vector to length `a = max(r1, r2)` and `ratio = min(r1, r2) / a ∈ (1e-4, 1]` (rotating major axis `+90°` when `r2 > r1`); provides exact point/quadrant/nearest/intersection evaluation.
  - `SPLINE (SPL)`: `degree = 3` open/closed `Fit Points` & `Control Vertices` (`>= 3` distinct points, consecutive distance `> 1e-7 mm`); smooth cubic curve tessellation + control/fit polygon points for selection preview.
- [ ] **Step 2: Implement `xlineRayGeometry.ts` (`F-XLINE-RAY-CONSTRUCT`)**
  - `XLINE (XL)` (`Hor`, `Ver`, `Ang`, `Offset`) & `RAY` tagged `[NON-CUT]` (`cncIntent: 'non-cut'`); viewport clipping helper for infinite rendering; OSNAP `INT`/`PER`/`NEA` candidate support.
  - Trim promotion: trimming one end of `XLINE` promotes to `RAY`; trimming the infinite tail of `RAY` promotes to finite `LINE` (`[CUT]` eligible!).
- [ ] **Step 3: Write unit tests (`ellipseSpline.test.ts`, `xlineRay.test.ts`) and verify with Vitest.**

---

### Task 3: Pack 3 Rendering, Snapping, Trim Promotion & CNC Isolation Integration (`Worker: m3-integrator`)

**Exclusive File Ownership:**
- Modify: `smart-cut-quote/src/components/mini-cad/CadEntityView.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/pointerSelection.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/pointSnap.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/breakLengthenCurves.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/gripsController.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/session.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/MiniCadCanvas.tsx`
- Modify: `smart-cut-quote/src/pages/MiniCad.tsx`
- Modify: `smart-cut-quote/src/pages/MiniCad.css`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/patternDrawIntegration.test.tsx`

- [ ] **Step 1: Render & hit-test `ELLIPSE`, `SPLINE`, `XLINE`, `RAY` and wire `XLINE → RAY → LINE` trim promotion.**
- [ ] **Step 2: Wire Ribbon buttons, `PatternDrawPanel`, command aliases (`AR`/`ARRAYRECT`, `ARRAYPOLAR`, `POL`/`POLYGON`, `EL`/`ELLIPSE`, `SPL`/`SPLINE`, `SLOT`, `XL`/`XLINE`, `RAY`, `PLINE` `A`/`L`), and Inspector CNC `[CUT]` vs `[NON-CUT]` inventory readout.**
- [ ] **Step 3: Write `patternDrawIntegration.test.tsx` and run full `vitest`, `tsc --noEmit`, and `npm run build:no-obfuscate`.**
