# SmartCut Mini CAD 2D — Workflow Completion & Gap Closure Specification (B01 Draft)

Status: **NOT_REVIEWED — Design & workflow specification for user review only; not an implementation claim.**
Screen ID: `CAD-WORKFLOW-COMPLETION`
Proposed Baseline ID: `CAD-WORKFLOW-COMPLETION-B01`
Date: `2026-11-24`

## 1. Purpose and Scope Boundary

`CAD-WORKFLOW-COMPLETION` (Pack 5 — the Gap-Closure & Cross-Pack Integration baseline) resolves every remaining workflow, curve-construction, transform-matrix, polyline-editing, clipboard, selection, centerline, and real-world DXF compatibility gap identified during the post-Pack-4 audit against mainstream AutoCAD 2D (`#1..#36` + practical CNC workflows), building cleanly atop all 13 approved baselines (`CAD-WORKSPACE-B01-MAIN-R2` through `CAD-ANNOTATE-BLOCKS-PLOT-B01`).

In scope for `CAD-WORKFLOW-COMPLETION-B01`:
1. **`F-CURVES-MECH-MODES`** (`GAP-1`: `CIRCLE` `Diameter D` & `Tan-Tan-Radius TTR`; `ARC` `Center-Start-End CSE` & `Start-End-Radius SER`) — Eliminates manual diameter-by-2 division for mechanical holes and adds tangent-circle and center/radius-driven arc construction.
2. **`F-REFERENCE-ALIGN-TRANSFORMS`** (`GAP-2`: Interactive `ROTATE` & `SCALE` + `Reference R` + `Copy C` + `ALIGN AL`) — Adds live canvas pick/rubber-band transforms, exact reference-length/angle calibration (`L_old → L_new`, `θ_old → θ_new`), copy-on-transform, and 2-point-pair `ALIGN` (move + rotate + optional uniform scale).
3. **`F-CROSS-ENTITY-MIRRTEXT`** (`GAP-3`: Universal Transform/Grip Matrix & `MIRRTEXT = 0`) — Extends `MOVE`, `COPY`, `ROTATE`, `MIRROR`, `SCALE`, and `Grips` across all entity types (`LINE`, `CIRCLE`, `ARC`, bulged `LWPOLYLINE`, `ELLIPSE`, `SPLINE`, `TEXT`/`MTEXT`, `DIM`, `MLEADER`, `HATCH`, `INSERT`) and enforces `MIRRTEXT = 0` by default so mirrored text/dimensions remain readable left-to-right.
4. **`F-PLINE-VERTEX-FENCE`** (`GAP-4`: Multi-Functional Polyline Vertex/Arc Grips & `TRIM`/`EXTEND` `Fence`) — Adds `Add Vertex`, `Remove Vertex`, and midpoint `Convert Line ↔ Arc` (`bulge`) editing on `LWPOLYLINE`s, plus 2-or-more-point `Fence` batch cutting/extending across multiple curves in 1 Undo step.
5. **`F-BOUNDARY-CONTOUR`** (`BOUNDARY` / `BO` / `BPOLY`) — Internal-point region pick with optional `Island detection` that extracts clean closed `LWPOLYLINE` cut contours from intersecting loose `LINE`/`ARC`/`CIRCLE` geometry without mutating source guides.
6. **`F-CLIPBOARD-MULTITAB`** (`COPYCLIP` `Ctrl+C`, `COPYBASE` `Ctrl+Shift+C`, `PASTECLIP` `Ctrl+V`, `PASTEBLOCK` `Ctrl+Shift+V`) — Cross-tab CAD clipboard preserving exact base-point coordinates, layers, styles, bulges, and block definitions when copying parts between open drawings.
7. **`F-SELECTSIMILAR-CENTER-DIMCHAIN`** (`SELECTSIMILAR`, `QSELECT`, `CENTERMARK` `CM`, `CENTERLINE` `CL`, `DIMCONTINUE` `DCO`, `DIMBASELINE` `DBA`) — Instant property/diameter-based batch selection (`e.g., all Ø8.5 holes`), `[NON-CUT]` hole centermarks & bisector centerlines, and chained/baseline linear & angular dimensioning.
8. **`F-FORGIVING-DXF-ACI-LTYPES`** (Forgiving DXF `R12..2018+`, 256 `ACI` Colors, Mechanical Linetypes) — Opens real-world customer DXF files without hard rejection by resolving all `ACI 1..255` colors + TrueColor, rendering `CONTINUOUS`/`DASHED`/`CENTER`/`HIDDEN`/`PHANTOM` linetypes (`PLINEGEN = 1`), and preserving unsupported DXF records/tables opaquely on Save/Export.

Out of scope / external gates:
- Native binary `.DWG` proprietary codec (`acadrust`/ODA external gate tracked in `PROJECT_STATUS.md`), 3D solid modeling, parametric constraint solver (`PlaneGCS`), and multi-viewport Paper Space `LAYOUT` sheets.

---

## 2. Reference Provenance Summary

Full provenance, URLs, SHA-256 digests (`130` archived original files, `729,795` bytes, `0` failures), and observed vs. proposed notes are documented in [SOURCE_MAP.md](SOURCE_MAP.md) and [SOURCE_MANIFEST.json](source/SOURCE_MANIFEST.json):
- **Autodesk AutoCAD 2026 Offline Archive (`docs/references/mini-cad-workflow-completion-2026/autodesk/`)**: `CIRCLE.htm`, `ARC.htm` (`WFC-E01`); `ROTATE.htm`, `SCALE.htm`, `ALIGN.htm` (`WFC-E02`); `MIRROR.htm`, `MIRRTEXT.htm` (`WFC-E03`); `ABOUT-POLYLINES.htm`, `PEDIT.htm`, `TRIM.htm` (`WFC-E04`); `BOUNDARY.htm`, `BOUNDARY-DIALOG.htm` (`WFC-E05`); `COPYCLIP.htm`, `COPYBASE.htm`, `PASTECLIP.htm`, `PASTEBLOCK.htm` (`WFC-E06`); `SELECTSIMILAR.htm`, `QSELECT-DIALOG.htm`, `CENTERMARK.htm`, `CENTERLINE.htm`, `DIMCONTINUE.htm`, `DIMBASELINE.htm` (`WFC-E07`); `COLOR-DIALOG.htm`, `LINETYPE.htm`, `DXF-IMPORT-EXPORT.htm` (`WFC-E08`).
- **QCAD Pinned Commit `887bcfe9c0ebc9aec0a91ab01c2345f3fc7c3fa9`**: `CircleCD.js`, `Circle2TR.js`, `ArcCPA.js`, `Arc2PR.js`, `Rotate.js`, `Scale.js`, `TranslateRotate.js`, `CopyWithReference.js`, `Paste.js` (GPL-3.0 behavioral reference only; zero code copied).

---

## 3. Function Contracts

### 3.1 `F-CURVES-MECH-MODES` — Mechanical `CIRCLE` (`Diameter`, `TTR`) & `ARC` (`CSE`, `SER`)

1. **`CIRCLE` Center-Diameter (`C` → `D`)**: Accepts `Center (cx, cy)` and `Diameter Ø` (`2e-7 < Ø <= 2e6 mm`), storing exact `r = Ø / 2`.
2. **`CIRCLE` Tan-Tan-Radius (`C` → `TTR`)**: Accepts two distinct coplanar tangent curves (`LINE`, `CIRCLE`, `ARC`) with seed pick hints `H1, H2` and `Radius R > 1e-7 mm`; solves the offset intersection locus closest to `(H1, H2)`. Rejects impossible radii (e.g., `2R < gap` between non-intersecting curves) inline without mutating history.
3. **`ARC` Center-Start-End (`CSE`) & Start-End-Radius (`SER`)**:
   - `CSE`: `Center C`, `Start P1` (`R = ||P1 - C|| > 1e-7 mm`), and `End ray P2` (projects `P2` onto circle `(C, R)` CCW by default, or CW when `Ctrl`/direction toggle is active).
   - `SER`: `Start P1`, `End P2` (`chord c = ||P2 - P1|| > 1e-7 mm`), and signed `Radius R` (`|R| >= c / 2 - 1e-7 mm`; `R > 0` minor arc `<= 180°`, `R < 0` major arc `> 180°`). Rejects `|R| < c / 2` inline.

---

### 3.2 `F-REFERENCE-ALIGN-TRANSFORMS` — `ROTATE`/`SCALE` `Reference` + `Copy` & 2-Point `ALIGN`

1. **`SCALE` Reference (`SC` → `R`)**: Given `basePoint`, reference length $L_{\text{ref}} > 1\text{e-}7\text{ mm}$ (typed scalar or 2 picked points), and target length $L_{\text{new}} > 1\text{e-}7\text{ mm}$, computes exact factor $k = L_{\text{new}} / L_{\text{ref}}$.
2. **`ROTATE` Reference (`RO` → `R`)**: Given `basePoint`, current angle $\theta_{\text{ref}}$ (scalar or 2 picked points), and target angle $\theta_{\text{new}}$, rotates by $\Delta\theta = \theta_{\text{new}} - \theta_{\text{ref}}$.
3. **`Copy (C)` Option**: In both `ROTATE` and `SCALE`, toggling `Copy = ON` keeps source entities intact and commits transformed clones with new IDs in 1 Undo step.
4. **`ALIGN (AL)`**: Maps `Source1 → Dest1` and `Source2 → Dest2` (`||S2 - S1|| > 1e-7`, `||D2 - D1|| > 1e-7`): translates `S1` to `D1`, rotates vector `S1→S2` onto `D1→D2`, and optionally scales uniformly by `||D2 - D1|| / ||S2 - S1||` (`Scale = Yes/No`).

---

### 3.3 `F-CROSS-ENTITY-MIRRTEXT` — Full Entity Transform Matrix & `MIRRTEXT = 0`

1. **Universal Matrix**: `MOVE`, `COPY`, `ROTATE`, `MIRROR`, `SCALE`, and direct `Grips` accept all unlocked visible entities across `LINE`, `CIRCLE`, `ARC`, bulged `LWPOLYLINE` (negating vertex `bulge` signs on reflection so arc curvature mirrors accurately!), `ELLIPSE` (mirroring `majorAxis` vector and angle span), `SPLINE`, `TEXT`/`MTEXT`, `DIM`, `MLEADER`, `HATCH`, and `INSERT`.
2. **`MIRRTEXT` System Toggle (Default `0`)**:
   - When `MIRRTEXT = 0` (industrial standard): `MIRROR` reflects the anchor/bounding box of `TEXT`, `MTEXT`, `DIM`, and `MLEADER` across the mirror axis while preserving normal left-to-right, upright readable glyph orientation.
   - When `MIRRTEXT = 1` (optional artistic/stencil laser mirror cut): reflects glyph geometry literally.

---

### 3.4 `F-PLINE-VERTEX-FENCE` — Multi-Functional Polyline Grips & `TRIM`/`EXTEND` `Fence`

1. **Polyline Vertex & Midpoint Actions (`PEDIT` / Grip Menu)**:
   - Vertex grip: `Stretch Vertex`, `Add Vertex` (inserts new vertex after active vertex), `Remove Vertex` (requires `>= 2` remaining vertices on open polyline or `>= 3` on closed polyline).
   - Segment midpoint grip: `Stretch Segment`, `Convert to Arc` (sets `bulge = tan(Δθ/4)` through picked arc apex), or `Convert to Line` (resets `bulge = 0`).
2. **`TRIM` / `EXTEND` `Fence (F)`**:
   - User draws a multi-segment polyline fence `F1 → F2 (→ F3...)`; every unlocked trimmable curve intersected by the fence is trimmed (or extended with `Shift`) at its nearest boundary intersections in **one atomic Undo entry**.

---

### 3.5 `F-BOUNDARY-CONTOUR` — Internal-Point `BOUNDARY` (`BO` / `BPOLY`)

1. **Behavior**: User picks an internal point `(px, py)` inside a region bounded by visible `LINE`, `ARC`, `CIRCLE`, `ELLIPSE`, or `LWPOLYLINE` curves:
   - Traces the minimal enclosing outer loop and (when `Island detection = ON`) enclosed interior hole loops.
   - Creates clean closed `LWPOLYLINE` entities on `currentLayer` (`[CUT]` ready) in 1 Undo step while leaving original construction curves untouched. Rejects open/unbounded regions with clear inline feedback highlighting any gap.

---

### 3.6 `F-CLIPBOARD-MULTITAB` — Cross-Tab CAD Clipboard (`COPYCLIP`, `COPYBASE`, `PASTECLIP`, `PASTEBLOCK`)

1. **`COPYCLIP (Ctrl+C)` & `COPYBASE (Ctrl+Shift+C)`**: Copies selected visible entities into the CAD clipboard (`COPYCLIP` defaults `basePoint` to selection bounding-box min-corner; `COPYBASE` uses explicit picked `basePoint`). Non-mutating (`CLEAN` & `Redo` preserved).
2. **`PASTECLIP (Ctrl+V)` & `PASTEBLOCK (Ctrl+Shift+V)`**: Inserts clipboard contents at target `(x, y)` in the same or another open tab (`PASTECLIP` creates independent entities; `PASTEBLOCK` wraps them into an auto-named `BLOCK` + `INSERT`), automatically registering any missing `Layer` or `Block` definitions in 1 Undo step.

---

### 3.7 `F-SELECTSIMILAR-CENTER-DIMCHAIN` — `SELECTSIMILAR` / `QSELECT`, `CENTERMARK` & Chained `DIM`

1. **`SELECTSIMILAR` & `QSELECT`**: Filters unlocked/visible entities by `Entity Kind`, `Layer`, `Color`, `Linetype`, or numeric `Radius / Diameter` (`= Equals`, `< Less`, `> Greater`, tolerance `1e-4 mm`). Selection-only action (`CLEAN` & `Redo` untouched).
2. **`CENTERMARK (CM)` & `CENTERLINE (CL)`**: Places ISO crosshair centermarks (with configurable overshoot `2.5 mm`) on `CIRCLE`/`ARC` or bisector centerline between two lines on `[NON-CUT]` `CENTER` linetype.
3. **`DIMCONTINUE (DCO)` & `DIMBASELINE (DBA)`**: Chains sequential `DIMLINEAR` / `DIMANGULAR` dimensions from the previous dimension's second extension line (`DCO`) or shared datum first extension line (`DBA` with automatic stack offset).

---

### 3.8 `F-FORGIVING-DXF-ACI-LTYPES` — Forgiving Customer DXF, 256 `ACI` Colors & Mechanical Linetypes

1. **Forgiving DXF Intake**: Accepts `AC1009 (R12)` through `AC1032 (2018+)` DXFs: imports all supported 2D geometry/tables into editable model state while retaining unsupported/3D/custom-proxy records in an immutable round-trip passthrough bag (showing a non-blocking *Intake Inventory Banner* instead of aborting file open).
2. **`ACI 1..255` + Mechanical Linetypes**: Resolves AutoCAD Color Index `1..255` (`1 Red`, `2 Yellow`, `3 Green`, `4 Cyan`, `5 Blue`, `6 Magenta`, `7 White/Black`, `8..255` full index palette) + TrueColor `(R,G,B)` + `ByLayer`/`ByBlock`, and renders `CONTINUOUS`, `DASHED`, `CENTER`, `HIDDEN`, and `PHANTOM` linetypes (`PLINEGEN = 1` corner-preserving dash generation).

---

## 4. Visual Variants & Verification Matrix (`draft.html`)

| Variant ID | Query `?state=` | Demonstrated Contract(s) | Primary Source Anchor |
| --- | --- | --- | --- |
| `ready` | `?state=ready` | Multi-tab workspace (`part-main.dwg` + `customer-intake.dxf`) & mechanical base fixture | `WFC-E01` |
| `circle-dia-ttr` | `?state=circle-dia-ttr` | `F-CURVES-MECH-MODES` — `CIRCLE` `Ø24.00` Diameter & `TTR R=16.00` tangent circle | `WFC-E01` |
| `arc-cse-ser` | `?state=arc-cse-ser` | `F-CURVES-MECH-MODES` — `ARC` `Center-Start-End` & `Start-End-Radius (R=28.00)` | `WFC-E01` |
| `scale-rotate-reference` | `?state=scale-rotate-reference` | `F-REFERENCE-ALIGN-TRANSFORMS` — `SCALE Reference (80→100 mm)` & `ROTATE Reference + Copy` | `WFC-E02` |
| `align-2point` | `?state=align-2point` | `F-REFERENCE-ALIGN-TRANSFORMS` — `ALIGN (AL)` 2-pair flange seat alignment | `WFC-E02` |
| `cross-entity-mirrtext` | `?state=cross-entity-mirrtext` | `F-CROSS-ENTITY-MIRRTEXT` — `MIRROR` bulged `PLINE` + `ARC` + `TEXT` with `MIRRTEXT=0` | `WFC-E03` |
| `pline-vertex-arc-grips` | `?state=pline-vertex-arc-grips` | `F-PLINE-VERTEX-FENCE` — Polyline `Add Vertex` & `Convert Segment Line → Arc` | `WFC-E04` |
| `trim-fence` | `?state=trim-fence` | `F-PLINE-VERTEX-FENCE` — `TRIM Fence` cutting 4 overhanging ribs in 1 stroke | `WFC-E04` |
| `boundary-dialog-pick` | `?state=boundary-dialog-pick` | `F-BOUNDARY-CONTOUR` — `BOUNDARY (BO)` dialog & internal-point closed `LWPOLYLINE` | `WFC-E05` |
| `clipboard-copybase-paste` | `?state=clipboard-copybase-paste` | `F-CLIPBOARD-MULTITAB` — Cross-tab `COPYBASE` (`customer-intake.dxf`) → `PASTECLIP` | `WFC-E06` |
| `selectsimilar-qselect` | `?state=selectsimilar-qselect` | `F-SELECTSIMILAR-CENTER-DIMCHAIN` — `QSELECT` / `SELECTSIMILAR` matching `Ø8.5` holes | `WFC-E07` |
| `centermark-dimcontinue` | `?state=centermark-dimcontinue` | `F-SELECTSIMILAR-CENTER-DIMCHAIN` — `CENTERMARK` + `CENTERLINE` + `DIMCONTINUE` chain | `WFC-E07` |
| `forgiving-dxf-aci-ltypes` | `?state=forgiving-dxf-aci-ltypes` | `F-FORGIVING-DXF-ACI-LTYPES` — Forgiving `R12/2018` DXF intake + `CENTER`/`HIDDEN` linetypes | `WFC-E08` |
| `aci-color-modal` | `?state=aci-color-modal` | `F-FORGIVING-DXF-ACI-LTYPES` — `Select Color (ACI 1..255)` & Linetype modal | `WFC-E08` |
| `validation-error-guard` | `?state=validation-error-guard` | Validation — Impossible `TTR` radius rejected while preserving `Redo` (`0 / 1`) | `WFC-E01` |
| `history` | `?state=history` | All contracts — `BOUNDARY` + `MIRRTEXT=0` + `COPYBASE/PASTE` Undo/Redo fidelity | `WFC-E03`, `WFC-E05` |
