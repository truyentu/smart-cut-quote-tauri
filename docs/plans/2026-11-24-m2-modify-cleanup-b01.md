# Milestone 2 (`CAD-MODIFY-CLEANUP-B01`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Follow `docs/approved/CAD-MODIFY-CLEANUP/B01/SPEC.md` and `docs/plans/2026-11-24-mini-cad-5packs-master-plan.md`. Never delete files. Preserve all existing M1 + MVP unit tests.

**Goal:** Implement all 7 approved Modify, Inquiry & CNC Cleanup contracts (`F-FILLET-CORNER`, `F-CHAMFER-BEVEL`, `F-STRETCH-CROSSING`, `F-POLYLINE-JOIN-EXPLODE`, `F-BREAK-LENGTHEN-CURVES`, `F-INQUIRY-MEASURE`, `F-CNC-OVERKILL-CLEANUP`).

**Architecture:** Dedicated pure geometric solvers for Fillet/Chamfer, Crossing-Window Stretch, Bulge-Preserving Join/Explode, Break/Lengthen/Quick-Trim/Offset, Read-Only Inquiry (including hole-aware Net Area), and Staged Overkill Cleanup, integrated into MiniCAD panels, canvas overlays, and command dispatcher.

**Tech Stack:** TypeScript, React 19, React-Konva, Zustand, Vitest.

---

### Task 1: Fillet, Chamfer, Crossing Stretch & Bulge-Preserving Join/Explode (`Worker: m2-corners-stretch`)

**Exclusive File Ownership:**
- Create: `smart-cut-quote/src/components/mini-cad/filletChamferGeometry.ts`
- Create: `smart-cut-quote/src/components/mini-cad/stretchJoinExplode.ts`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/filletChamfer.test.ts`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/stretchJoinExplode.test.ts`

- [ ] **Step 1: Implement `filletChamferGeometry.ts` (`F-FILLET-CORNER` & `F-CHAMFER-BEVEL`)**
  - `FILLET (F)`: `0 <= R <= 1e6 mm`, `Shift` override forces `R_eff = 0` without overwriting stored `R`; `Trim` vs `No Trim` (`CIRCLE` never trimmed); supports `LINE`–`LINE`, `LINE`–`ARC`/`CIRCLE`, `ARC`–`ARC`, two segments of `POLYLINE`, and `Polyline` whole-contour mode. Shared layer → `ByLayer` on that layer, else `currentLayer`.
  - `CHAMFER (CHA)`: `Distance (D1, D2)` in pick order, `Angle (Length D1, Angle θ ∈ (0°, 90°))`, `0,0` / `Shift` sharp-corner override, `Trim` / `No Trim`, and `Polyline` mode beveling consecutive linear corners while skipping bulged arc spans.
- [ ] **Step 2: Implement `stretchJoinExplode.ts` (`F-STRETCH-CROSSING` & `F-POLYLINE-JOIN-EXPLODE`)**
  - `STRETCH (S)`: crossing window `[x_min, x_max] × [y_min, y_max]` + `basePoint` + target/DDE; translates enclosed entities (including `CIRCLE` with center inside box) rigidly by `(Δx, Δy)` while stretching inside endpoints/vertices of crossed `LINE`/`POLYLINE`/`ARC` (preserving segment `bulge` on unstretched spans); aborts batch if any edge collapses `<= 1e-7 mm`; ignores locked/xref/hidden entities.
  - `JOIN (J)` & `PEDIT (PE) Close/Open`: merges collinear `LINE`s into single `LINE`; chains contiguous unlocked `LINE` + `ARC` + `POLYLINE` within `joinTolerance = 1e-4 mm` into single `POLYLINE` with exact `bulge = tan(Δθ / 4)` and `closed = true` when ends meet within `1e-4 mm`.
  - `EXPLODE (X)`: splits unlocked `POLYLINE` into constituent `LINE` (`|bulge| <= 1e-9`) and `ARC` (`|bulge| > 1e-9`) primitives inheriting layer & raw style in 1 Undo step.
- [ ] **Step 3: Write unit tests (`filletChamfer.test.ts`, `stretchJoinExplode.test.ts`) and verify with Vitest.**

---

### Task 2: Break, Lengthen, Full-Curve Trim/Offset, Inquiry Measure & CNC Overkill (`Worker: m2-curves-inquiry-overkill`)

**Exclusive File Ownership:**
- Create: `smart-cut-quote/src/components/mini-cad/breakLengthenCurves.ts`
- Create: `smart-cut-quote/src/components/mini-cad/inquiryMeasure.ts`
- Create: `smart-cut-quote/src/components/mini-cad/InquiryOverlayPanel.tsx`
- Create: `smart-cut-quote/src/components/mini-cad/overkillCleanup.ts`
- Create: `smart-cut-quote/src/components/mini-cad/OverkillDialog.tsx`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/breakLengthenCurves.test.ts`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/inquiryOverkill.test.ts`

- [ ] **Step 1: Implement `breakLengthenCurves.ts` (`F-BREAK-LENGTHEN-CURVES`)**
  - `BREAKATPOINT`: 1-point `0 mm` gap split on open `LINE`, `ARC`, `POLYLINE` (rejects `CIRCLE`).
  - `BREAK (BR)`: 2-point span removal (`CIRCLE` → CCW `ARC` from `P2` to `P1`; interior split → 2 segments; endpoint break → shortened curve).
  - `LENGTHEN (LEN)`: `Delta (ΔL)`, `Percent (p > 0%)`, `Total (L_total > 1e-7)`, and `Dynamic` on open `LINE` or `ARC` near picked end.
  - Full-curve `TRIM` / `EXTEND` Quick Mode across `LINE`, `ARC`, `CIRCLE`, `POLYLINE` with `Shift` Trim↔Extend invert, plus `ARC` & `POLYLINE` inward/outward `OFFSET` with clean corner mitering/filleting.
- [ ] **Step 2: Implement `inquiryMeasure.ts` & `InquiryOverlayPanel.tsx` (`F-INQUIRY-MEASURE`)**
  - Strictly read-only (`dirty`, `Undo`, `Redo` untouched): `Quick` clearances/angles around cursor, `DIST (DI)` (`L, ΔX, ΔY, ∠θ°`), `Radius/Diameter`, **hole-aware Net Enclosed Area & Cut Perimeter (`AREA / AA`)** subtracting interior holes/slots (`CIRCLE`s and inner closed `POLYLINE`s), `LIST (LI)` entity dump, and `ID` WCS coordinate readout.
- [ ] **Step 3: Implement `overkillCleanup.ts` & `OverkillDialog.tsx` (`F-CNC-OVERKILL-CLEANUP`)**
  - `Tolerance ∈ [1e-7, 10] mm` (`0.0001` Exact CAD, `0.01` CNC Import presets), `Ignore Object Properties` (`Layer`, `Color`, `Linetype`, `Lineweight`).
  - Staged `Quét kiểm tra (Preview)` dry-run highlighting redundant/overlapping geometry in magenta with `Trước → Sau` breakdown; `Làm sạch (Apply)` commits 1 atomic Undo entry (no-op if `0` issues).
- [ ] **Step 4: Write unit tests (`breakLengthenCurves.test.ts`, `inquiryOverkill.test.ts`) and verify with Vitest.**

---

### Task 3: Pack 2 Rendering, Modify Panel & Session Integration (`Worker: m2-integrator`)

**Exclusive File Ownership:**
- Modify: `smart-cut-quote/src/components/mini-cad/CadEntityView.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/pointerSelection.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/modifyController.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/ModifyPanel.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/session.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/MiniCadCanvas.tsx`
- Modify: `smart-cut-quote/src/pages/MiniCad.tsx`
- Modify: `smart-cut-quote/src/pages/MiniCad.css`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/modifyCleanupIntegration.test.tsx`

- [ ] **Step 1: Upgrade `CadEntityView.tsx` & `pointerSelection.ts` for bulged `POLYLINE` segments**
  - Render bulged `POLYLINE` arc segments accurately via Konva `Shape` `sceneFunc` when any vertex has `|bulge| > 1e-9` (keeping `<Line>` when straight so existingKonva mock tests remain 100% compatible!).
  - Update `pickEntity` & `regionEntities` to hit-test bulged arc spans accurately.
- [ ] **Step 2: Integrate Pack 2 commands, Ribbon buttons, Modify sub-panels, Inquiry overlay & Overkill modal**
  - Wire `F`/`FILLET`, `CHA`/`CHAMFER`, `S`/`STRETCH`, `J`/`JOIN`, `X`/`EXPLODE`, `PE`/`PEDIT`, `BR`/`BREAK`, `BREAKATPOINT`, `LEN`/`LENGTHEN`, `MEA`/`MEASUREGEOM`, `DI`/`DIST`, `AA`/`AREA`, `LI`/`LIST`, `ID`, `OVERKILL`, plus `Shift` override in `TRIM`/`EXTEND`/`FILLET`/`CHAMFER`, preserving existing `modifyRuntime.test.tsx` controls & labels!
- [ ] **Step 3: Write `modifyCleanupIntegration.test.tsx` and run full `vitest`, `tsc --noEmit`, and `npm run build:no-obfuscate`.**
