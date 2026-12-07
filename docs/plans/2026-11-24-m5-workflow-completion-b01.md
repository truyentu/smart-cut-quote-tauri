# Milestone 5 (`CAD-WORKFLOW-COMPLETION-B01`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Follow `docs/approved/CAD-WORKFLOW-COMPLETION/B01/SPEC.md` and `docs/plans/2026-11-24-mini-cad-5packs-master-plan.md`. Never delete files. Preserve all existing M1–M4 + MVP unit tests.

**Goal:** Implement all 8 approved Workflow Completion & Gap Closure contracts (`F-CURVES-MECH-MODES`, `F-REFERENCE-ALIGN-TRANSFORMS`, `F-CROSS-ENTITY-MIRRTEXT`, `F-PLINE-VERTEX-FENCE`, `F-BOUNDARY-CONTOUR`, `F-CLIPBOARD-MULTITAB`, `F-SELECTSIMILAR-CENTER-DIMCHAIN`, `F-FORGIVING-DXF-ACI-LTYPES`).

**Architecture:** Mechanical circle/arc solvers (`Ø`, `TTR`, `CSE`, `SER`), universal 16-entity transform/grip matrix (`Reference`, `Copy`, `ALIGN`, `MIRRTEXT = 0`), multi-functional Polyline vertex/arc grips + `TRIM Fence`, planar region `BOUNDARY (BO)`, cross-tab CAD clipboard (`COPYBASE`/`PASTECLIP`/`PASTEBLOCK`), `SELECTSIMILAR`/`QSELECT` + `CENTERMARK`/`DIMCONTINUE`, and forgiving `R12..2018+` DXF intake with 256 `ACI` colors, mechanical linetypes (`PLINEGEN = 1`), and opaque round-trip passthrough.

**Tech Stack:** TypeScript, React 19, React-Konva, Zustand, Vitest.

---

### Task 1: Mechanical Curves, Universal Transforms (`Reference`, `ALIGN`, `MIRRTEXT=0`), Polyline Grips, `Fence` & `BOUNDARY` (`Worker: m5-curves-transforms-pline`)

**Exclusive File Ownership:**
- Create: `smart-cut-quote/src/components/mini-cad/mechCurvesGeometry.ts`
- Create: `smart-cut-quote/src/components/mini-cad/universalTransforms.ts`
- Create: `smart-cut-quote/src/components/mini-cad/plineFenceBoundary.ts`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/mechCurvesTransforms.test.ts`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/plineFenceBoundary.test.ts`

- [ ] **Step 1: Implement `mechCurvesGeometry.ts` (`F-CURVES-MECH-MODES`)**
  - `CIRCLE` Center-Diameter (`C` → `D`): `2e-7 < Ø <= 2e6 mm` → `r = Ø / 2`.
  - `CIRCLE` Tan-Tan-Radius (`C` → `TTR`): solves tangent offset loci across `LINE`, `CIRCLE`, `ARC` closest to seed picks `(H1, H2)`; rejects impossible radii inline without mutating history.
  - `ARC` Center-Start-End (`CSE`, CCW default / CW toggle) and Start-End-Radius (`SER`, signed `R > 0` minor `<= 180°`, `R < 0` major `> 180°`, rejecting `|R| < chord / 2 - 1e-7`).
- [ ] **Step 2: Implement `universalTransforms.ts` (`F-REFERENCE-ALIGN-TRANSFORMS` & `F-CROSS-ENTITY-MIRRTEXT`)**
  - `SCALE` `Reference (R)` (`k = L_new / L_ref`), `ROTATE` `Reference (R)` (`Δθ = θ_new - θ_ref`), `Copy (C)` clone option on `ROTATE` & `SCALE`, and 2-point-pair `ALIGN (AL)` (`S1→D1, S2→D2`, optional uniform scale).
  - Universal matrix across all 16 entity kinds (`LINE`, `CIRCLE`, `ARC`, bulged `POLYLINE` negating vertex `bulge` on reflection, `ELLIPSE`, `SPLINE`, `TEXT`/`MTEXT`, `DIMENSION`, `MLEADER`, `HATCH`, `INSERT`, `CENTERMARK`, `CENTERLINE`).
  - Enforces `MIRRTEXT = 0` default (reflects text/dim/mleader anchor while keeping glyphs upright left-to-right) and `MIRRTEXT = 1` literal mirror mode.
- [ ] **Step 3: Implement `plineFenceBoundary.ts` (`F-PLINE-VERTEX-FENCE` & `F-BOUNDARY-CONTOUR`)**
  - Multi-functional `POLYLINE` grip actions: `Stretch Vertex`, `Add Vertex`, `Remove Vertex` (`>= 2` open / `>= 3` closed), `Stretch Segment`, `Convert to Arc` (`bulge = tan(Δθ/4)`), `Convert to Line` (`bulge = 0`).
  - `TRIM` / `EXTEND` `Fence (F)`: multi-point polyline fence batch cutting/extending all intersected curves in 1 atomic Undo entry.
  - `BOUNDARY (BO / BPOLY)`: internal-point `(px, py)` minimal enclosing loop + optional `Island detection` hole loops from intersecting `LINE`/`ARC`/`CIRCLE`/`ELLIPSE`/`POLYLINE` guides, emitting closed `[CUT]` `POLYLINE`s without mutating source guides (highlighting gaps if open/unbounded).
- [ ] **Step 4: Write unit tests (`mechCurvesTransforms.test.ts`, `plineFenceBoundary.test.ts`) and verify with Vitest.**

---

### Task 2: Cross-Tab Clipboard, `SELECTSIMILAR`/`QSELECT`, `CENTERMARK`/`DIMCONTINUE` & Forgiving DXF + 256 ACI (`Worker: m5-clipboard-select-dxf`)

**Exclusive File Ownership:**
- Create: `smart-cut-quote/src/components/mini-cad/cadClipboard.ts`
- Create: `smart-cut-quote/src/components/mini-cad/selectSimilarDimChain.ts`
- Create: `smart-cut-quote/src/components/mini-cad/QuickSelectModal.tsx`
- Create: `smart-cut-quote/src/components/mini-cad/forgivingDxfCodec.ts`
- Create: `smart-cut-quote/src/components/mini-cad/AciColorLinetypeModal.tsx`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/clipboardSelectDimChain.test.ts`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/forgivingDxfAci.test.ts`

- [ ] **Step 1: Implement `cadClipboard.ts` (`F-CLIPBOARD-MULTITAB`)**
  - HMR-safe cross-tab clipboard storing deep-cloned entities, `basePoint` (`COPYCLIP` bbox min-corner vs `COPYBASE` explicit picked point), source layers, and referenced block definitions.
  - `COPYCLIP (Ctrl+C)` & `COPYBASE (Ctrl+Shift+C)` are strictly non-mutating (`CLEAN` & `Redo` preserved).
  - `PASTECLIP (Ctrl+V)` & `PASTEBLOCK (Ctrl+Shift+V)` translate entities to target `(x, y)` in any open tab, auto-registering missing `Layer` & `Block` definitions in 1 atomic Undo step.
- [ ] **Step 2: Implement `selectSimilarDimChain.ts` & `QuickSelectModal.tsx` (`F-SELECTSIMILAR-CENTER-DIMCHAIN`)**
  - `SELECTSIMILAR` & `QSELECT` filtering unlocked/visible entities by `Kind`, `Layer`, `Color`, `Linetype`, or numeric `Radius / Diameter` (`=`, `<`, `>`, tolerance `1e-4 mm`) without touching `CLEAN` or `Redo`.
  - `[NON-CUT]` `CENTERMARK (CM)` (`CIRCLE`/`ARC` crosshair with overshoot `2.5 mm`) & `CENTERLINE (CL)` (angle/parallel bisector between two `LINE`s) on `CENTER` linetype.
  - `DIMCONTINUE (DCO)` & `DIMBASELINE (DBA)` chaining from last linear/angular dimension's 2nd or 1st extension line with automatic baseline stack offset.
- [ ] **Step 3: Implement `forgivingDxfCodec.ts` & `AciColorLinetypeModal.tsx` (`F-FORGIVING-DXF-ACI-LTYPES`)**
  - Complete AutoCAD 256 `ACI 1..255` RGB palette + TrueColor `(420)` + `ByLayer`/`ByBlock`, plus mechanical linetypes `CONTINUOUS`, `DASHED`, `CENTER`, `HIDDEN`, `PHANTOM` (`PLINEGEN = 1` dash arrays).
  - `inspectForgivingDxf(content)` & `writeForgivingDxf(...)`: accepts `AC1009 (R12)` through `AC1032 (2018+)`, parses `LINE`, `CIRCLE`, `ARC`, bulged `LWPOLYLINE`/`POLYLINE`, `ELLIPSE`, `SPLINE`, `XLINE`, `RAY`, `TEXT`, `MTEXT`, `DIMENSION`, `MLEADER`, `HATCH`, `BLOCKS`/`INSERT`, `LAYER`, `LTYPE`, and stores unsupported/3D/XDATA/`OBJECTS` sections in an immutable passthrough bag preserved on Save/Export alongside a non-blocking *Intake Inventory Banner*.
- [ ] **Step 4: Write unit tests (`clipboardSelectDimChain.test.ts`, `forgivingDxfAci.test.ts`) and verify with Vitest.**

---

### Task 3: Pack 5 Full-Workspace Integration & Cross-Pack Polish (`Worker: m5-integrator`)

**Exclusive File Ownership:**
- Modify: `smart-cut-quote/src/components/mini-cad/CadFileDialogs.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/useCadFiles.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/layerDocument.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/CadEntityView.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/TransformPanel.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/transformController.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/gripsController.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/session.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/MiniCadCanvas.tsx`
- Modify: `smart-cut-quote/src/pages/MiniCad.tsx`
- Modify: `smart-cut-quote/src/pages/MiniCad.css`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/workflowCompletionIntegration.test.tsx`

- [ ] **Step 1: Wire `CENTER`/`HIDDEN`/`PHANTOM` linetype rendering (`PLINEGEN = 1`), `ACI 1..255` color picker modal, and Forgiving DXF Open/Save/Export (`CadFileDialogs.tsx` + *Intake Inventory Banner*) while preserving all strict tests in `dxfOpenFlow.test.tsx` & `dxfDocument.test.ts`!**
- [ ] **Step 2: Wire `CIRCLE Ø/TTR`, `ARC CSE/SER`, `SCALE/ROTATE Reference + Copy`, `ALIGN`, `MIRRTEXT`, Polyline grip menu, `TRIM Fence`, `BOUNDARY`, `Ctrl+C`/`Ctrl+Shift+C`/`Ctrl+V`/`Ctrl+Shift+V` cross-tab clipboard, `SELECTSIMILAR`/`QSELECT`, `CENTERMARK`/`CENTERLINE`, and `DIMCONTINUE`/`DIMBASELINE`.**
- [ ] **Step 3: Write `workflowCompletionIntegration.test.tsx` and run full `vitest` (all 58 legacy + all M1–M5 suites), `tsc --noEmit`, and `npm run build:no-obfuscate`.**
