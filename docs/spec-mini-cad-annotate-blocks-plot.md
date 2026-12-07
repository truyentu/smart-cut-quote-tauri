# SmartCut Mini CAD 2D — Annotations, Blocks, Purge & Plot Specification (B01 Draft)

Status: **NOT_REVIEWED — Design & workflow specification for user review only; not an implementation claim.**
Screen ID: `CAD-ANNOTATE-BLOCKS-PLOT`
Proposed Baseline ID: `CAD-ANNOTATE-BLOCKS-PLOT-B01`
Date: `2026-11-24`

## 1. Purpose and Scope Boundary

`CAD-ANNOTATE-BLOCKS-PLOT` (Pack 4 — the final pack of the 4-pack Mainstream 2D CAD Expansion) completes SmartCut MiniCAD's shop-drawing documentation, reusable symbol (`BLOCK`/`INSERT`), drawing hygiene (`PURGE`/`UNITS`), and scaled vector PDF output (`PLOT`/`EXPORTPDF`) capabilities while preserving the approved workspace shell (`CAD-WORKSPACE-B01-MAIN-R2`) and building cleanly atop all 12 approved baselines (`CAD-WORKSPACE` through `CAD-PATTERN-DRAW-B01`).

In scope for `CAD-ANNOTATE-BLOCKS-PLOT-B01`:
1. **`F-TEXT-MTEXT-UNICODE`** (`TEXT` / `DT`, `MTEXT` / `MT` / `T`, `STYLE`) — Full Unicode Vietnamese single-line and multi-line text creation & in-place editing with height, rotation, justification, empty-string prevention, and clear separation between non-cut shop notes (`NOTE`/`DIM`) vs laser-etch marking (`ETCH`).
2. **`F-DIMENSIONS-2D`** (`DIM`, `DIMLINEAR` / `DLI`, `DIMALIGNED` / `DAL`, `DIMRADIUS` / `DRA`, `DIMDIAMETER` / `DDI`, `DIMANGULAR` / `DAN`, `DIMORDINATE` / `DOR`, `DIMSTYLE` `ISO-25`) — Metric 2D mechanical and CNC datum dimensions placed on non-cut annotation layers (`[NON-CUT]`), excluded from laser through-cut paths while preserved in DXF & PDF output.
3. **`F-MLEADER-CALLOUT`** (`MLEADER` / `MLD`) — Arrowhead + landing elbow + horizontal shelf callouts with Unicode fabrication notes in one Undoable transaction.
4. **`F-HATCH-ISLANDS`** (`HATCH` / `H`) — Closed-boundary and internal-point region hatching (`ANSI31`, `ANSI32`, `SOLID`) with **automatic interior hole/slot island exclusion**, ignored during OSNAP (`OSOPTIONS` parity) and excluded from CNC cut-contour extraction.
5. **`F-BLOCK-INSERT-EXPLODE`** (`BLOCK` / `B`, `INSERT` / `I`, `BLOCKSPALETTE` + `EXPLODE`) — Named block definition (`Base Point`, `Convert`/`Retain`/`Delete`), scaled/rotated `INSERT` block reference placement, DXF `BLOCKS` intake compatibility, and 1-step `EXPLODE` to primitives for CNC nesting.
6. **`F-PURGE-UNITS`** (`PURGE` / `PU` & `UNITS` / `UN`) — Safe removal of unreferenced layers/blocks/styles (protecting layer `0`, `currentLayer`, and active references) in 1 Undo step, plus unit precision configuration and explicit `Inch → mm (×25.4)` conversion for imperial customer DXFs.
7. **`F-PLOT-EXPORTPDF`** (`PLOT` / `Ctrl+P` & `EXPORTPDF`) — Model-space vector PDF / print composer (`A4`/`A3`, `Landscape`/`Portrait`, `Extents`/`Window`, `Fit` or exact `1:1`/`1:2`, `Monochrome` vs `Layer Colors`) as a strictly non-mutating export operation.

Out of scope / deferred beyond the 4-pack 2D expansion:
- Multi-sheet Paper Space `LAYOUT` viewports with per-viewport layer overrides, external DWG `XREF` editing, dynamic parametric block constraints (`BEDIT` action parameters), `.ctb`/`.stb` legacy AutoCAD pen tables, and 3D modeling/rendering.

---

## 2. Reference Provenance Summary

Full provenance, URLs, SHA-256 digests (`123` archived files in Pack 4 + 6 chapters in `AUTOCAD-2026-UI-001`, `0` download failures), and observed vs. proposed notes are documented in [SOURCE_MAP.md](SOURCE_MAP.md) and [SOURCE_MANIFEST.json](source/SOURCE_MANIFEST.json):
- **Autodesk AutoCAD 2026 Offline Archive (`docs/references/mini-cad-annotate-blocks-plot-2026/autodesk/`)**: `TEXT.htm`, `MTEXT.htm`, `STYLE.htm` (`ABP-E01`); `DIM.htm`, `DIMLINEAR.htm`, `DIMALIGNED.htm`, `DIMRADIUS.htm`, `DIMDIAMETER.htm`, `DIMANGULAR.htm`, `DIMORDINATE.htm`, `DIMSTYLE.htm`, `MLEADER.htm` (`ABP-E02`); `HATCH.htm` (`ABP-E03`); `BLOCK-DIALOG.htm`, `BLOCK.htm`, `INSERT.htm`, `BLOCKSPALETTE.htm` (`ABP-E04`); `PURGE.htm`, `UNITS.htm`, `PLOT.htm`, `EXPORTPDF.htm` (`ABP-E05`).
- **QCAD Pinned Commit `887bcfe9c0ebc9aec0a91ab01c2345f3fc7c3fa9`**: `Text.js`, `HatchFromSelection.js`, `DimAligned.js`, `DimRadial.js`, `DimDiametric.js`, `DimAngular.js`, `CreateBlock.js`, `InsertBlock.js` (GPL-3.0 behavioral reference only; zero code copied).

---

## 3. Function Contracts

### 3.1 `F-TEXT-MTEXT-UNICODE` — Unicode Vietnamese `TEXT` & `MTEXT`

1. **Inputs & Guards**:
   - `Kind`: `TEXT` (single-line baseline point) or `MTEXT` (multi-line paragraph box width `W > 1 mm`).
   - `Height h`: finite scalar `0.1 <= h <= 1e5 mm`; `Rotation ∠θ°`; `Justification` (`Left`, `Center`, `Right`, `Middle`).
   - `Content`: UTF-8 Unicode string preserving full Vietnamese diacritics (`ă, â, đ, ê, ô, ơ, ư` and tone marks). Whitespace-only/empty content is rejected without creating an entity.
2. **CNC Layer Semantics**:
   - Placed on `NOTE`/`DIM` → tagged `[NON-CUT]` (shop documentation only).
   - Placed on `ETCH` → tagged `[ETCH-MARK]` (laser engraving/marking pass, distinct from `[CUT]` through-cut contours).

---

### 3.2 `F-DIMENSIONS-2D` — Metric `ISO-25` 2D Dimensions (`DLI`, `DAL`, `DRA`, `DDI`, `DAN`, `DOR`)

1. **Supported Dimension Types**:
   - `DIMLINEAR` (`DLI`): horizontal or vertical distance between `P1` and `P2` at offset `d_off`.
   - `DIMALIGNED` (`DAL`): true Euclidean distance `||P2 - P1||` parallel to segment `P1–P2`.
   - `DIMRADIUS` (`DRA`) & `DIMDIAMETER` (`DDI`): `R<r>` and `Ø<2r>` leader callouts anchored to `CIRCLE` or `ARC`.
   - `DIMANGULAR` (`DAN`): angle `θ°` between two non-parallel `LINE`s or included sweep of an `ARC`.
   - `DIMORDINATE` (`DOR`): `X` or `Y` datum coordinate measured from WCS/part datum `(0, 0)`.
2. **Invariants**: Stored on `DIM` (`[NON-CUT]`), formatted to active `DIMSTYLE` / `UNITS` decimal places, excluded from CNC cut-contour extraction, and committed as 1 atomic Undo entry.

---

### 3.3 `F-MLEADER-CALLOUT` — Multi-Leader Fabrication Notes (`MLEADER` / `MLD`)

1. **Structure**: Arrowhead tip `P1` (snappable via OSNAP to part feature) → landing point `P2` → horizontal shoulder + non-empty Unicode note text on `DIM`/`NOTE` `[NON-CUT]`. Rejects degenerate `P1 == P2` (`<= 1e-7 mm`) or empty callout text.

---

### 3.4 `F-HATCH-ISLANDS` — Island-Aware Region Hatching (`HATCH` / `H`)

1. **Boundary & Island Resolution**:
   - Accepts closed outer contour (`LWPOLYLINE`, `CIRCLE`, `ELLIPSE`, or closed loop) and automatically subtracts enclosed interior closed contours (holes, slots, cutouts) so hatch lines/fills never cross interior holes.
   - Patterns: `ANSI31` (`45°` single hatch), `ANSI32` (steel double-line), and `SOLID` fill, with `Scale > 0.05` and `Angle θ°`.
2. **Snap & CNC Isolation**:
   - Hatch geometry is `[NON-CUT]` and ignored by default in running OSNAPs (`OSOPTIONS` behavior) so interior hatch strokes never hijack cursor snaps.

---

### 3.5 `F-BLOCK-INSERT-EXPLODE` — Block Definitions & References (`BLOCK` / `INSERT`)

1. **`BLOCK` (`B`)**:
   - Requires non-empty unique `Block Name` (`[A-Za-z0-9_-]{1,64}`), `Base Point (bx, by)`, and `1..N` unlocked source entities; supports `Convert to Block` (replaces selection with 1 `INSERT`), `Retain`, or `Delete` in 1 Undo step.
2. **`INSERT` (`I`) & `EXPLODE` (`X`)**:
   - Places a block reference at `(x, y)` with `Scale > 1e-4` and `Rotation ∠θ°`.
   - `EXPLODE` decomposes a selected `INSERT` into independent transformed constituent entities (inheriting concrete layers for layer `0` block primitives per AutoCAD rules) so nested parts can be edited or nested directly.

---

### 3.6 `F-PURGE-UNITS` — Safe Drawing `PURGE` (`PU`) & `UNITS` (`UN`)

1. **`PURGE` (`PU`)**:
   - Scans and lists unreferenced non-default layers (excluding `0` and `currentLayer`) and unreferenced block definitions (zero `INSERT` instances in document), plus any orphan zero-length/empty records.
   - Dry-run preview shows exact purgeable items vs protected active items; `Purge Checked` commits 1 atomic Undo transaction (or no-op if nothing purgeable).
2. **`UNITS` (`UN`)**:
   - Configures display/input unit tag (`mm`, `inch`, `unitless`) and linear decimal precision (`0..4`).
   - Provides an explicit **Convert Imperial `Inch → mm (×25.4)`** action that scales all unlocked model geometry and block definitions by `25.4` in **one atomic Undoable transaction**!

---

### 3.7 `F-PLOT-EXPORTPDF` — Vector PDF & Scaled Print Composer (`PLOT` / `EXPORTPDF`)

1. **Parameters & Read-Only Guarantee**:
   - Paper: `A4 (297×210 mm)` or `A3 (420×297 mm)`, `Landscape` / `Portrait`.
   - Area & Scale: `Extents` or `Window`; `Fit to Paper` or exact metric ratio (`1:1`, `1:2`, `2:1`).
   - Style: `Monochrome (Black technical lines)` vs `Use Layer Colors`.
   - Previewing or exporting a PDF sheet **never** modifies document geometry, **never** flips `DIRTY`, and **never** clears `Redo`.

---

## 4. Visual Variants & Verification Matrix (`draft.html`)

| Variant ID | Query `?state=` | Demonstrated Contract(s) | Primary Source Anchor |
| --- | --- | --- | --- |
| `ready` | `?state=ready` | Workspace shell + CNC bracket ready for shop drawing & block/purge audit | `ABP-E01` |
| `text-mtext-vietnamese` | `?state=text-mtext-vietnamese` | `F-TEXT-MTEXT-UNICODE` — Unicode Vietnamese `MTEXT` shop note & `ETCH` marking | `ABP-E01` |
| `dim-linear-aligned` | `?state=dim-linear-aligned` | `F-DIMENSIONS-2D` — `DIMLINEAR` (`120.00`, `70.00`) & `DIMALIGNED` (`28.28`) | `ABP-E02` |
| `dim-rad-dia-ang` | `?state=dim-rad-dia-ang` | `F-DIMENSIONS-2D` — `DIMDIAMETER` (`Ø24.00`), `DIMRADIUS` (`R14.00`), `DIMANGULAR` (`45.0°`) | `ABP-E02` |
| `dim-ordinate-cnc` | `?state=dim-ordinate-cnc` | `F-DIMENSIONS-2D` — `DIMORDINATE` (`X/Y` datum coordinates from `0,0`) | `ABP-E02` |
| `mleader-callout` | `?state=mleader-callout` | `F-MLEADER-CALLOUT` — Arrow + landing shelf fabrication callout | `ABP-E02` |
| `hatch-islands-ansi31` | `?state=hatch-islands-ansi31` | `F-HATCH-ISLANDS` — `ANSI31` `45°` section hatch excluding interior bore & slot islands | `ABP-E03` |
| `hatch-solid` | `?state=hatch-solid` | `F-HATCH-ISLANDS` — `SOLID` fill zone (`[NON-CUT]`, OSNAP-ignored) | `ABP-E03` |
| `block-define-dialog` | `?state=block-define-dialog` | `F-BLOCK-INSERT-EXPLODE` — *Block Definition* modal (`FASTENER_M8`, Base Point, Convert) | `ABP-E04` |
| `block-insert-instances` | `?state=block-insert-instances` | `F-BLOCK-INSERT-EXPLODE` — Multiple scaled/rotated `INSERT` references & `EXPLODE` | `ABP-E04` |
| `purge-dialog` | `?state=purge-dialog` | `F-PURGE-UNITS` — *Purge Unused Items* modal auditing unused layers/blocks vs protected items | `ABP-E05` |
| `units-inch-mm` | `?state=units-inch-mm` | `F-PURGE-UNITS` — `UNITS` config & `Inch → mm (×25.4)` conversion | `ABP-E05` |
| `plot-pdf-preview` | `?state=plot-pdf-preview` | `F-PLOT-EXPORTPDF` — `A4 Landscape · 1:1 / Fit · Monochrome` sheet preview (`CLEAN` kept) | `ABP-E05` |
| `validation-error-guard` | `?state=validation-error-guard` | Validation — Empty `TEXT` / zero `INSERT` scale rejected preserving `Redo` | `ABP-E01`, `ABP-E04` |
| `history` | `?state=history` | All contracts — `DIM` + `HATCH` + `INSERT` + `PURGE` Undo/Redo & CNC cut isolation | `ABP-E02`, `ABP-E04` |
