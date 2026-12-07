# SmartCut Mini CAD 2D — Essential Modify, Inquiry & CNC Cleanup Specification (B01 Draft)

Status: **NOT_REVIEWED — Design & workflow specification for user review only; not an implementation claim.**
Screen ID: `CAD-MODIFY-CLEANUP`
Proposed Baseline ID: `CAD-MODIFY-CLEANUP-B01`
Date: `2026-11-24`

## 1. Purpose and Scope Boundary

`CAD-MODIFY-CLEANUP` (Pack 2 of the 4-pack Mainstream 2D CAD Expansion) completes SmartCut MiniCAD's everyday 2D modification, curve-topology editing, non-mutating geometric inquiry, and CNC laser/plasma/router profile cleanup workflows while preserving the approved workspace shell (`CAD-WORKSPACE-B01-MAIN-R2`) and building cleanly on `CAD-MODIFY-B01`, `CAD-MODIFY-TRANSFORMS-B01-R2`, `CAD-LAYERS-ADVANCED-B01`, and the newly approved `CAD-PRECISION-UX-B01`.

In scope for `CAD-MODIFY-CLEANUP-B01`:
1. **`F-FILLET-CORNER`** (`FILLET` / `F`) — Tangent circular-arc corner rounding (`R > 0`) and sharp-corner intersection trim/extend (`R = 0` or `Shift`-pick override) across `LINE`–`LINE`, `LINE`–`ARC`/`CIRCLE`, `ARC`–`ARC`, and `LWPOLYLINE` corners/loops, with `Trim` / `No Trim` control.
2. **`F-CHAMFER-BEVEL`** (`CHAMFER` / `CHA`) — Asymmetric/symmetric corner beveling by `Distance (D1, D2)` (applied in 1st/2nd pick order) or `Angle (Length D1, Angle θ)`, `0,0` / `Shift` sharp-corner override, `Trim` / `No Trim`, and whole-`Polyline` option.
3. **`F-STRETCH-CROSSING`** (`STRETCH` / `S`) — Crossing-window vertex/endpoint partition + `basePoint` + destination / Direct Distance Entry (`DDE`): stretches crossed endpoints/vertices while translating completely enclosed entities (including enclosed `CIRCLE`s) rigidly in one atomic transaction.
4. **`F-POLYLINE-JOIN-EXPLODE`** (`JOIN` / `J`, `EXPLODE` / `X`, `PEDIT` `Close`/`Open` + `bulge` fidelity) — Collinear line merging, contiguous `LINE` + `ARC` + `LWPOLYLINE` chaining into single `LWPOLYLINE` contours preserving per-segment DXF `bulge = tan(sweep / 4)`, and lossless `EXPLODE` back into constituent `LINE` and `ARC` primitives.
5. **`F-BREAK-LENGTHEN-CURVES`** (`BREAK` / `BR`, `BREAKATPOINT`, `LENGTHEN` / `LEN`, plus full-curve `TRIM` Quick Mode / `EXTEND` / `OFFSET`) — Single-point zero-gap split (`BREAKATPOINT`), two-point span removal (`BREAK`, including `CIRCLE` → CCW `ARC`), `LENGTHEN` (`Delta`, `Percent`, `Total`, `Dynamic`), Quick-Mode `TRIM`/`EXTEND` across all 2D curves with `Shift` Trim↔Extend invert, and `ARC` + `LWPOLYLINE` contour `OFFSET`.
6. **`F-INQUIRY-MEASURE`** (`MEASUREGEOM` / `MEA`, `DIST` / `DI`, `AREA` / `AA`, `LIST` / `LI`, `ID`) — Read-only canvas overlays and inspector readouts for Quick dynamic distances/angles, 2-point `Distance` (`L, ΔX, ΔY, ∠θ°`), curve `Radius/Diameter`, **hole-aware Net Enclosed Area & Perimeter** (outer contour minus interior holes/slots), `LIST` entity dump, and `ID` coordinate pick — never mutating `DIRTY` or Undo/Redo.
7. **`F-CNC-OVERKILL-CLEANUP`** (`OVERKILL` — *Delete Duplicate Objects*) — Staged CNC profile cleanup dialog with geometric `Tolerance`, `Ignore property` mask, dry-run entity/overlap reduction preview, and single-transaction removal of exact duplicates, micro-segments, and collinear overlaps.

Out of scope / deferred to Packs 3–4:
- `POLYGON`, `ELLIPSE`, `SPLINE`, `ARRAYRECT`/`ARRAYPOLAR`, `SLOT`, `XLINE`/`RAY` (Pack 3).
- `TEXT`/`MTEXT`, `DIM*`, `MLEADER`, `HATCH`, `BLOCK`/`INSERT`, `PURGE`, `PLOT`/PDF (Pack 4).
- 3D solid filleting/chamfering, NURBS spline curve-fit `PEDIT`, and automatic kerf-lead-in CAM toolpath generation (handled downstream in SmartCut Nesting).

---

## 2. Reference Provenance Summary

Full provenance, URLs, SHA-256 digests (`147` archived original files, `1,079,518` bytes, `0` failures), and observed vs. proposed notes are documented in [SOURCE_MAP.md](SOURCE_MAP.md) and [SOURCE_MANIFEST.json](source/SOURCE_MANIFEST.json):
- **Autodesk AutoCAD 2026 Offline Archive (`docs/references/mini-cad-modify-cleanup-2026/autodesk/`)**: `FILLET.htm` (`MOD-E01`), `CHAMFER.htm` (`MOD-E02`), `STRETCH.htm` (`MOD-E03`), `JOIN.htm` / `EXPLODE.htm` / `PEDIT.htm` (`MOD-E04`), `BREAK.htm` / `BREAKATPOINT.htm` / `LENGTHEN.htm` (`MOD-E05`), `TRIM.htm` / `EXTEND.htm` / `OFFSET.htm` / `MOVE.htm` / `COPY.htm` / `ERASE.htm` (`MOD-E06`), `MEASUREGEOM.htm` / `DIST.htm` / `LIST.htm` / `ID.htm` (`MOD-E07`), and `OVERKILL-DIALOG.htm` / `OVERKILL.htm` (`MOD-E08`).
- **QCAD Pinned Commit `887bcfe9c0ebc9aec0a91ab01c2345f3fc7c3fa9` (`docs/references/mini-cad-modify-cleanup-2026/qcad/`)**: `Round.js`, `Bevel.js`, `Stretch.js`, `Explode.js`, `Lengthen.js`, `Offset.js`, `AutoTrim.js`, `Trim.js`, `TrimBoth.js`, `InfoDistanceEE.js`, `InfoAngle.js`, `InfoArea.js` — audited strictly for 2D edge cases (GPL-3.0 reference only; zero code copied).

---

## 3. Function Contracts

### 3.1 `F-FILLET-CORNER` — Corner Fillet & `R=0` Sharp Intersection (`FILLET` / `F`)

1. **Inputs & Options**:
   - Two distinct unlocked visible curve picks (`LINE`–`LINE`, `LINE`–`ARC`/`CIRCLE`, `ARC`–`ARC`, or two segments of one `LWPOLYLINE`), or `Polyline` mode on a single `LWPOLYLINE`.
   - `Radius R`: finite scalar `0 <= R <= 1e6 mm`. Holding `Shift` on the second pick temporarily forces `R_eff = 0` without overwriting the stored `R` setting.
   - `Trim Mode`: `Trim` (default — trims/extends picked open curves to tangent/intersection endpoints) vs `No Trim` (inserts fillet arc while leaving original curves untrimmed; `CIRCLE` entities are never trimmed even when `Trim` is `ON`).
2. **Geometric & Style Rules**:
   - When `R_eff <= 1e-7 mm`: trims or extends both open curves to their unique 2D intersection (equivalent to `TrimBoth`); rejects parallel/non-intersecting curves inline.
   - When `R_eff > 1e-7 mm`: selects the tangent circle quadrant matching the picked side vectors; rejects if `R_eff` exceeds available tangent geometry or produces degenerate residual length `<= 1e-7 mm`.
   - Layer/style: if both picked entities share the same layer, the created `ARC` inherits that layer (`ByLayer`); otherwise it uses `currentLayer`.

---

### 3.2 `F-CHAMFER-BEVEL` — Distance & Angle Corner Bevel (`CHAMFER` / `CHA`)

1. **Modes**:
   - **Distance Mode**: `D1 >= 0`, `D2 >= 0` (`<= 1e6 mm`) measured from the virtual intersection point along the 1st picked segment (`D1`) and 2nd picked segment (`D2`) toward the picked interior sides.
   - **Angle Mode**: `Length D1 > 0` along the 1st picked segment and `Angle θ ∈ (0°, 90°)` beveling across to the 2nd segment.
   - **`0,0` or `Shift` Override**: trims/extends both linear segments to a sharp corner without inserting a bevel segment.
   - **`Polyline` Option**: bevels all eligible consecutive linear corners of a selected `LWPOLYLINE` in a single transaction, skipping arc-bulge segments cleanly.

---

### 3.3 `F-STRETCH-CROSSING` — Crossing-Window Stretch (`STRETCH` / `S`)

1. **Selection Partition**:
   - User defines a **Crossing Window** `[x_min, x_max] × [y_min, y_max]` (plus optional additive/subtractive picks), then picks `basePoint` and target point (cursor snap, explicit coordinate, `<angle` lock, or `DDE` scalar from Pack 1).
   - For each unlocked visible entity intersecting the crossing window:
     - **Completely enclosed** (all vertices / bounding geometry inside window, or `CIRCLE` whose `center` is inside window): translates rigidly by $(\Delta x, \Delta y)$.
     - **Partially crossed `LINE`**: moves only the endpoint inside the window; keeps the outside endpoint fixed.
     - **Partially crossed `LWPOLYLINE`**: moves vertices inside the window while keeping outside vertices anchored (preserving segment `bulge` values on unstretched spans).
     - **Partially crossed `ARC`**: recomputes 3-point arc through moved/fixed endpoints if valid; rejects if collinear/degenerate.
2. **Safety**: Locked, xref, or hidden entities inside the crossing box are ignored; any stretch that collapses an edge to `<= 1e-7 mm` aborts the entire batch with inline error.

---

### 3.4 `F-POLYLINE-JOIN-EXPLODE` — Bulge-Preserving `JOIN` (`J`), `EXPLODE` (`X`) & `PEDIT`

1. **`LWPOLYLINE` Bulge Model**:
   - Every `LWPOLYLINE` vertex $i$ carries optional `bulge` $b_i = \tan(\Delta\theta_i / 4)$ ($b_i = 0$ for straight segment, $b_i > 0$ for CCW arc, $b_i < 0$ for CW arc; $|b_i| = 1$ for semicircle).
2. **`JOIN` (`J`)**:
   - **Collinear `LINE`s**: two or more collinear `LINE`s on unlocked visible layers (even separated by a collinear gap when explicitly selected) merge into one `LINE` spanning extreme endpoints.
   - **Contiguous Chain (`LINE` / `ARC` / `LWPOLYLINE`)**: chains unlocked segments whose endpoints meet within `joinTolerance = 1e-4 mm` into a single `LWPOLYLINE` (inheriting source entity's layer/style), converting `ARC`s to exact `bulge` values and marking `closed = true` when start and end coincide within `1e-4 mm`.
3. **`EXPLODE` (`X`)**:
   - Splits each selected unlocked `LWPOLYLINE` into individual `LINE` (`|bulge| <= 1e-9`) and `ARC` (`|bulge| > 1e-9`) primitives inheriting the polyline's layer and raw style in one atomic Undo step.

---

### 3.5 `F-BREAK-LENGTHEN-CURVES` — `BREAK`, `BREAKATPOINT`, `LENGTHEN` & Quick `TRIM`/`EXTEND`/`OFFSET`

1. **`BREAKATPOINT` & `BREAK` (`BR`)**:
   - `BREAKATPOINT`: splits an unlocked open `LINE`, `ARC`, or `LWPOLYLINE` at single point `P` (projected onto curve within aperture) into two contiguous entities with `0 mm` gap. Rejects `CIRCLE` (requires 2 points).
   - `BREAK`: removes curve portion between `P1` and `P2` (`CIRCLE` converts to CCW `ARC` from `P2` to `P1`; interior break on `LINE`/`ARC` yields two disjoint segments; endpoint break shortens entity).
2. **`LENGTHEN` (`LEN`)**:
   - Modifies open `LINE` or `ARC` near the picked end by `Delta (ΔL)`, `Percent (p > 0%)`, `Total (L_total > 1e-7 mm)`, or `Dynamic` drag while keeping opposite endpoint and line angle / arc center+radius fixed.
3. **Full-Curve `TRIM` (`TR`) / `EXTEND` (`EX`) Quick Mode & `OFFSET` (`O`)**:
   - `TRIM` and `EXTEND` default to **Quick Mode** (all visible curves serve as implicit boundaries; `Standard` explicit-boundary mode remains selectable). Holding `Shift` temporarily inverts `TRIM` ↔ `EXTEND`.
   - `OFFSET` (`d > 1e-7 mm`) offsets `LINE` parallel, `CIRCLE`/`ARC` concentrically (`r ± d > 1e-7 mm`), and `LWPOLYLINE` contours inward/outward with clean corner mitering/filleting.

---

### 3.6 `F-INQUIRY-MEASURE` — Non-Mutating `MEASUREGEOM`, `DIST`, `AREA`, `LIST` & `ID`

1. **Read-Only Guarantee**:
   - Entering, hovering, clicking, or exiting `MEASUREGEOM` (`MEA`), `DIST` (`DI`), `AREA` (`AA`), `LIST` (`LI`), or `ID` **never** modifies entities/layers, **never** marks the tab `DIRTY`, and **never** pushes Undo or clears Redo.
2. **Modes & Readouts**:
   - **Quick Measure**: highlights nearest orthogonal clearances and corner angles around cursor in amber dashed callouts.
   - **Distance (`DI`)**: 2-point `L`, `ΔX`, `ΔY`, and WCS `∠θ°`.
   - **Net Area (`AA`)**: picks a closed outer profile (or interior point of a closed region) and computes gross outer area, subtracts enclosed interior holes/slots (`CIRCLE`s and closed inner `LWPOLYLINE`s), and reports `Net Area (mm²)`, `Gross Area (mm²)`, `Holes Subtracted`, and `Total Cut Perimeter (mm)` — directly matching CNC sheet-metal quoting needs.
   - **`LIST` (`LI`) & `ID`**: outputs selected entity handle, type, layer, style, exact coordinates/radius/sweep/bulges, length/area, or picked WCS point `(X, Y, 0.000)`.

---

### 3.7 `F-CNC-OVERKILL-CLEANUP` — `OVERKILL` Duplicate & Overlap Cleanup

1. **Dialog & Parameters (`OVERKILL`)**:
   - `Tolerance`: finite scalar in `[1e-7, 10] mm` (presets: `0.0001 mm` Exact CAD, `0.01 mm` CNC Import).
   - `Ignore Object Properties`: checkboxes for `Layer`, `Color`, `Linetype`, `Lineweight`.
   - `Cleanup Rules`:
     - Delete exact duplicate entities (`LINE`, `CIRCLE`, `ARC`, `LWPOLYLINE` within tolerance & property-match rules).
     - Combine collinear overlapping or end-to-end `LINE` segments.
     - Remove degenerate zero-length micro-entities (`length <= tolerance`).
     - Deduplicate coincident consecutive `LWPOLYLINE` vertices.
2. **Staged Dry-Run → Atomic Apply**:
   - Clicking `Quét kiểm tra (Preview)` runs a non-mutating audit and highlights redundant/overlapping geometry in magenta while reporting exact counts (`Trước → Sau`, duplicates, collinear merges, micro-segments, skipped locked entities).
   - Clicking `Làm sạch (Apply)` commits all removals/merges as **one atomic Undo entry** (unless `0` issues found, which exits cleanly as a no-op without pushing history).

---

## 4. Visual Variants & Verification Matrix (`draft.html`)

| Variant ID | Query `?state=` | Demonstrated Contract(s) | Primary Source Anchor |
| --- | --- | --- | --- |
| `ready` | `?state=ready` | Workspace shell + Slotted CNC bracket fixture (`12` raw entities incl. open corners, split chain & duplicates) | `MOD-E06` |
| `fillet-arc` | `?state=fillet-arc` | `F-FILLET-CORNER` — `FILLET` `R = 12 mm` (`Trim = ON`) tangent corner arc preview & result | `MOD-E01` |
| `fillet-zero-sharp` | `?state=fillet-zero-sharp` | `F-FILLET-CORNER` — `FILLET` `R = 0` (`Shift` sharp-corner intersection trim/extend) | `MOD-E01` |
| `chamfer-distance` | `?state=chamfer-distance` | `F-CHAMFER-BEVEL` — `CHAMFER` `D1 = 16, D2 = 10 mm` bevel preview & commit | `MOD-E02` |
| `stretch-crossing` | `?state=stretch-crossing` | `F-STRETCH-CROSSING` — Crossing window stretching bracket right end + moving hole rigidly `+25 mm` | `MOD-E03` |
| `join-contour` | `?state=join-contour` | `F-POLYLINE-JOIN-EXPLODE` — `JOIN` chaining `LINE` + `ARC` segments into closed bulged `LWPOLYLINE` | `MOD-E04` |
| `explode-polyline` | `?state=explode-polyline` | `F-POLYLINE-JOIN-EXPLODE` — `EXPLODE` decomposing bulged `LWPOLYLINE` into `LINE` + `ARC` primitives | `MOD-E04` |
| `break-lengthen` | `?state=break-lengthen` | `F-BREAK-LENGTHEN-CURVES` — `BREAK` 2-point gap & `LENGTHEN` (`Delta +18 mm`) | `MOD-E05` |
| `trim-quick-shift` | `?state=trim-quick-shift` | `F-BREAK-LENGTHEN-CURVES` — `TRIM` Quick Mode on curve overhang + `Shift`-to-`EXTEND` | `MOD-E06` |
| `offset-contour` | `?state=offset-contour` | `F-BREAK-LENGTHEN-CURVES` — `OFFSET` `d = 6 mm` on closed contour & `ARC` | `MOD-E06` |
| `measure-quick-dist` | `?state=measure-quick-dist` | `F-INQUIRY-MEASURE` — `MEASUREGEOM` Quick clearances & 2-point `DIST` (`CLEAN` preserved) | `MOD-E07` |
| `measure-net-area` | `?state=measure-net-area` | `F-INQUIRY-MEASURE` — Hole-aware **Net Area & Cut Perimeter** subtracting interior hole & slot | `MOD-E07` |
| `overkill-dialog` | `?state=overkill-dialog` | `F-CNC-OVERKILL-CLEANUP` — `OVERKILL` modal with tolerance, property mask & dry-run audit | `MOD-E08` |
| `overkill-result-error` | `?state=overkill-result-error` | `F-CNC-OVERKILL-CLEANUP`, `F-FILLET-CORNER` — Applied cleanup + invalid radius rejection preserving Redo | `MOD-E08` |
| `history` | `?state=history` | All contracts — Atomic `OVERKILL` + `FILLET` Undo/Redo round-trip preserving IDs, bulges & metadata | `MOD-E01`, `MOD-E08` |
