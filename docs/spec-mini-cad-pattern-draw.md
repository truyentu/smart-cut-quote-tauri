# SmartCut Mini CAD 2D — Pattern & Extended Draw Specification (B01 Draft)

Status: **NOT_REVIEWED — Design & workflow specification for user review only; not an implementation claim.**
Screen ID: `CAD-PATTERN-DRAW`
Proposed Baseline ID: `CAD-PATTERN-DRAW-B01`
Date: `2026-11-24`

## 1. Purpose and Scope Boundary

`CAD-PATTERN-DRAW` (Pack 3 of the 4-pack Mainstream 2D CAD Expansion) expands SmartCut MiniCAD's geometric authoring and pattern-generation toolkit to cover everyday mechanical, sheet-metal, flange, and artistic/logo 2D CAD workflows while preserving the approved workspace shell (`CAD-WORKSPACE-B01-MAIN-R2`) and building atop `CAD-DRAW-B01`, `CAD-DRAW-CURVES-B01`, `CAD-PRECISION-UX-B01`, and `CAD-MODIFY-CLEANUP-B01`.

In scope for `CAD-PATTERN-DRAW-B01`:
1. **`F-ARRAY-RECT`** (`ARRAYRECT` / `AR` Rectangular) — $N_{\text{col}} \times N_{\text{row}}$ grid pattern generation with signed column/row spacing (`ΔX, ΔY`), safety cap (`<= 1000` copies), live ghost preview, and non-associative independent entity output in one Undoable transaction for immediate DXF/CNC compatibility.
2. **`F-ARRAY-POLAR`** (`ARRAYPOLAR` / `AR` Polar) — Bolt-circle and radial flange pattern generation around an explicit `Center (cx, cy)` with configurable `Items (2..360)`, `Fill Angle` (`±360°`, default `+360°` CCW), and `Rotate Items` (`ON` / `OFF`) in one Undoable transaction.
3. **`F-POLYGON-REGULAR`** (`POLYGON` / `POL`) — Regular `3..1024`-sided closed `LWPOLYLINE` authoring via **Inscribed in Circle (`I`)**, **Circumscribed about Circle (`C` — Across-Flats `AF` hex nut standard)**, or **2-Point Edge (`E`)** mode.
4. **`F-ELLIPSE-ANALYTIC`** (`ELLIPSE` / `EL`) — Analytic DXF `ELLIPSE` and Elliptical Arc authoring (`Center` and `Axis-End` modes) storing normalized `majorAxis` vector and `minorToMajorRatio ∈ (1e-4, 1]` for lossless DXF round-trip.
5. **`F-SPLINE-FIT-CV`** (`SPLINE` / `SPL`) — Smooth cubic (`degree = 3`) open/closed `SPLINE` authoring and preservation (`Fit Points` and `Control Vertices` representations) so artistic/logo DXF contours import, edit, and preview cleanly.
6. **`F-PLINE-ARC-SLOT`** (`PLINE` `Line`/`Arc` sub-mode & `SLOT` generator) — Seamless `Line` ↔ `Arc (A)` switching inside `PLINE` (producing exact DXF vertex `bulge = tan(sweep / 4)`) plus a dedicated **Oblong Slot (`SLOT`)** helper (`Center-to-Center` or `Overall Length` + `Width` + `Angle`) emitting a clean 4-vertex `bulge = 1` closed `LWPOLYLINE`.
7. **`F-XLINE-RAY-CONSTRUCT`** (`XLINE` / `XL` & `RAY`) — Infinite (`Hor`, `Ver`, `Ang`, `Offset`) and semi-infinite construction guides on non-cut construction state: eligible for OSNAP and `TRIM` boundaries (converting `XLINE` → `RAY` → finite `LINE`), while automatically excluded from CNC cut-contour export/quoting until trimmed finite.

Out of scope / deferred to Pack 4:
- `TEXT` / `MTEXT` / `STYLE`, associative/non-associative `DIM*` (`DIMLINEAR`, `DIMALIGNED`, `DIMRADIUS`, `DIMDIAMETER`, `DIMANGULAR`, `DIMORDINATE`), `MLEADER`, `HATCH` (with island detection), `BLOCK` / `INSERT`, `PURGE`, `UNITS`, and `PLOT` / `EXPORTPDF` (Pack 4).
- Path arrays (`ARRAYPATH`), 3D arrays, dynamic associative array grip-editing objects (`ARRAY` associative blocks), and NURBS degree `> 3` weight editing.

---

## 2. Reference Provenance Summary

Full file-level provenance, URLs, SHA-256 digests (`81` archived original files, `646,047` bytes, `0` failures), and observed vs. proposed notes are documented in [SOURCE_MAP.md](SOURCE_MAP.md) and [SOURCE_MANIFEST.json](source/SOURCE_MANIFEST.json):
- **Autodesk AutoCAD 2026 Offline Archive (`docs/references/mini-cad-pattern-draw-2026/autodesk/`)**: `ARRAYRECT.htm` & `ARRAY.htm` (`PAT-E01`), `ARRAYPOLAR.htm` & `ABOUT-ARRAYS.htm` (`PAT-E02`), `POLYGON.htm` (`PAT-E03`), `ELLIPSE.htm` (`PAT-E04`), `SPLINE.htm` (`PAT-E05`), `PLINE.htm` & `RECTANG.htm` (`PAT-E06`), and `XLINE.htm` & `RAY.htm` (`PAT-E07`).
- **QCAD Pinned Commit `887bcfe9c0ebc9aec0a91ab01c2345f3fc7c3fa9` (`docs/references/mini-cad-pattern-draw-2026/qcad/`)**: `ShapePolygonAFCP.js`, `ShapePolygonAFPP.js`, `EllipseArcCPPA.js`, `SplineControlPoints.js` — audited strictly for 2D geometry parameterization (GPL-3.0 reference only; zero code copied).

---

## 3. Function Contracts

### 3.1 `F-ARRAY-RECT` — Rectangular Grid Pattern (`ARRAYRECT`)

1. **Inputs & Bounds**:
   - Selection: `1..N` unlocked visible geometric entities (`LINE`, `CIRCLE`, `ARC`, `LWPOLYLINE`, `ELLIPSE`, `SPLINE`). Locked/hidden/construction-infinite entities are rejected with clear feedback.
   - Grid parameters: integer `Columns >= 1`, `Rows >= 1` with `2 <= Columns * Rows <= 1000`; finite `ΔX` (`|ΔX| > 1e-7 mm` if `Columns > 1`) and `ΔY` (`|ΔY| > 1e-7 mm` if `Rows > 1`) within `±1e6 mm`.
2. **Execution**:
   - Live dashed preview shows all $(N_{\text{col}} \cdot N_{\text{row}} - 1)$ translated instances at offsets $((c \cdot \Delta X),\ (r \cdot \Delta Y))$ for $0 \le c < N_{\text{col}},\ 0 \le r < N_{\text{row}},\ (c, r) \ne (0, 0)$.
   - `Apply` commits independent entities preserving source `layer`, `color`, `linetype`, `lineweight`, and `bulge` in **one atomic Undo entry**.

---

### 3.2 `F-ARRAY-POLAR` — Radial / Bolt-Circle Pattern (`ARRAYPOLAR`)

1. **Inputs & Bounds**:
   - Selection: `1..N` unlocked visible geometric entities; `Center (cx, cy)` in WCS `±1e6 mm`; integer `Items ∈ [2, 360]`; `Fill Angle ∈ [-360°, 360°]` (`|Fill| >= 1°`); `Rotate Items` boolean (`true` default).
2. **Angular Step & Rotation Rules**:
   - If $|\text{Fill}| = 360^\circ$, step $\Delta\theta = \text{Fill} / N_{\text{items}}$ (avoids overlapping last copy on source item `0`!).
   - If $|\text{Fill}| < 360^\circ$, step $\Delta\theta = \text{Fill} / (N_{\text{items}} - 1)$ spanning inclusively from $0^\circ$ to $\text{Fill}$.
   - When `Rotate Items = true`, each copy $k \in \{1..N_{\text{items}}-1\}$ rotates rigidly around `Center` by $k \cdot \Delta\theta$; when `false`, each entity's reference anchor orbits `Center` by $k \cdot \Delta\theta$ without rotating the entity's local orientation.

---

### 3.3 `F-POLYGON-REGULAR` — Inscribed, Circumscribed (`AF`) & Edge Polygon (`POLYGON` / `POL`)

1. **Modes**:
   - Integer `Sides N ∈ [3, 1024]` (default `6`).
   - **Inscribed (`I`)**: `Center (cx, cy)`, `Radius R > 1e-7 mm`, orientation $\theta_0$: vertices $V_k = (cx + R \cos(\theta_0 + 2\pi k / N),\ cy + R \sin(\theta_0 + 2\pi k / N))$.
   - **Circumscribed (`C` — Across-Flats `AF = 2 R_af`)**: `Center (cx, cy)`, apothem $R_{\text{af}} > 1e-7\text{ mm}$: circumradius $R_v = R_{\text{af}} / \cos(\pi / N)$ with flat midpoint normal at $\theta_0$ so opposite flats measure exactly $2 R_{\text{af}}$.
   - **Edge (`E`)**: first edge `P1 → P2` (`L = |P2 - P1| > 1e-7 mm`), stepping interior turn angle $2\pi / N$ CCW around the loop.
2. **Output**: Standard closed `LWPOLYLINE` (`bulge = 0` on all $N$ vertices) on `currentLayer`.

---

### 3.4 `F-ELLIPSE-ANALYTIC` — Analytic Ellipse & Elliptical Arc (`ELLIPSE` / `EL`)

1. **DXF-Compliant Normalization**:
   - Accepts `Center (cx, cy)`, semi-axes $r_1 > 1\text{e-}7$, $r_2 > 1\text{e-}7\text{ mm}$, rotation $\phi^\circ$, and optional parameter span $[\alpha_1, \alpha_2]$.
   - Automatically normalizes so `majorAxis` vector $(m_x, m_y)$ has length $a = \max(r_1, r_2)$ and `ratio` $= \min(r_1, r_2) / a \in (1\text{e-}4, 1]$ (swapping axis orientation by $+90^\circ$ when $r_2 > r_1$), guaranteeing 100% valid DXF Group `11/21/40` `ELLIPSE` records!

---

### 3.5 `F-SPLINE-FIT-CV` — Cubic Fit & Control-Vertex Splines (`SPLINE` / `SPL`)

1. **Representation & Modes**:
   - Stores exact `degree = 3` spline definition (`fitPoints` or `controlPoints`, `closed` flag) on `currentLayer` (or preserved source layer on import).
   - Requires `>= 3` non-collinear/distinct points for open fit curve (or `>= 3` distinct points for closed loop); rejects coincident consecutive points (`<= 1e-7 mm`).
   - Renders smooth cubic Bezier/Catmull-Rom/B-spline curve on canvas alongside subtle control/fit polygon preview when selected.

---

### 3.6 `F-PLINE-ARC-SLOT` — `PLINE` Line/Arc Bulge Authoring & `SLOT` Generator

1. **`PLINE` Arc (`A`) / Line (`L`) Sub-Mode**:
   - Allows multi-segment `LWPOLYLINE` authoring mixing straight segments (`bulge = 0`) and circular arc segments (`bulge = tan(sweep / 4)`), with `Close` (`C`) and step `Undo` (`U`).
2. **`SLOT` Sheet-Metal Oblong Hole Helper**:
   - Parameterized by `Center (cx, cy)`, `Center-to-Center Span L_cc >= 1e-7 mm` (or `Overall Length L_all = L_cc + W`, `L_all > W`), `Width W > 1e-7 mm`, and `Angle θ°`.
   - Emits a single closed 4-vertex `LWPOLYLINE` with alternating `bulge = 0` straight sides and `bulge = +1` semicircular caps (`R = W / 2`), ready for Pack 2 `EXPLODE`, `OFFSET`, `STRETCH`, and `Net Area` island subtraction.

---

### 3.7 `F-XLINE-RAY-CONSTRUCT` — Infinite & Semi-Infinite Construction Lines (`XLINE` / `RAY`)

1. **Semantics & CNC Contour Safety**:
   - `XLINE` (`XL`): infinite line through `basePoint` at `Angle θ°` (`Hor = 0°`, `Ver = 90°`, custom `θ°`, or parallel `Offset`).
   - `RAY`: semi-infinite ray starting at `basePoint` along `Angle θ°`.
   - Tagged as **Construction Geometry** (rendered clipped to viewport bounds with distinct construction dash):
     - Eligible for OSNAP (`INT`, `PER`, `NEA`) and usable as cutting boundaries.
     - **Trimming lifecycle**: trimming one side of an `XLINE` converts it to a `RAY`; trimming the infinite tail of a `RAY` converts it into a standard finite `LINE`!
     - Untrimmed `XLINE`/`RAY` entities are **excluded from CNC cut-contour export/nesting** so infinite lines never break bounding-box or quote calculations.

---

## 4. Visual Variants & Verification Matrix (`draft.html`)

| Variant ID | Query `?state=` | Demonstrated Contract(s) | Primary Source Anchor |
| --- | --- | --- | --- |
| `ready` | `?state=ready` | Workspace shell + Flange & Mounting Plate base fixture | `PAT-E01` |
| `array-rect` | `?state=array-rect` | `F-ARRAY-RECT` — `4×3` Rectangular hole array (`ΔX=20, ΔY=16 mm`) | `PAT-E01` |
| `array-polar-rot` | `?state=array-polar-rot` | `F-ARRAY-POLAR` — `6`-item `360°` bolt-circle array (`Rotate = ON`) | `PAT-E02` |
| `array-polar-norot` | `?state=array-polar-norot` | `F-ARRAY-POLAR` — `5`-item `180°` radial array (`Rotate = OFF`) | `PAT-E02` |
| `polygon-inscribed-circum` | `?state=polygon-inscribed-circum` | `F-POLYGON-REGULAR` — Hex `Circumscribed AF=16` vs `Inscribed R=12` | `PAT-E03` |
| `polygon-edge` | `?state=polygon-edge` | `F-POLYGON-REGULAR` — Pentagon (`N=5`) constructed from 2-point `Edge` | `PAT-E03` |
| `ellipse-center-arc` | `?state=ellipse-center-arc` | `F-ELLIPSE-ANALYTIC` — Full rotated `ELLIPSE` + `240°` Elliptical Arc | `PAT-E04` |
| `spline-fit-closed` | `?state=spline-fit-closed` | `F-SPLINE-FIT-CV` — Smooth open & closed cubic `SPLINE` curves | `PAT-E05` |
| `pline-arc-bulge` | `?state=pline-arc-bulge` | `F-PLINE-ARC-SLOT` — Mixed `Line` + `Arc (bulge)` `LWPOLYLINE` profile | `PAT-E06` |
| `slot-helper` | `?state=slot-helper` | `F-PLINE-ARC-SLOT` — `SLOT` oblong cutout (`L_cc=24, W=10, ∠30°`) | `PAT-E06` |
| `xline-ray-construct` | `?state=xline-ray-construct` | `F-XLINE-RAY-CONSTRUCT` — `XLINE` / `RAY` guides & `XLINE → RAY → LINE` conversion | `PAT-E07` |
| `array-error-guard` | `?state=array-error-guard` | `F-ARRAY-RECT`, `F-ARRAY-POLAR` — Cap/invalid count rejection preserving Redo | `PAT-E01` |
| `cnc-compat-recap` | `?state=cnc-compat-recap` | All contracts — Inspector CNC cut-ready vs `[NON-CUT]` construction inventory | `PAT-E02`, `PAT-E07` |
| `history` | `?state=history` | All contracts — Atomic `ARRAYPOLAR` + `SLOT` + `ELLIPSE` Undo/Redo fidelity | `PAT-E02`, `PAT-E04` |
