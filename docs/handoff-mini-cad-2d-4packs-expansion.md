# SmartCut MiniCAD 2D — 5-Pack Mainstream Expansion & Gap-Closure Implementation Handoff

Date: `2026-11-24`
Design Authority: [APPROVALS.md](APPROVALS.md) (`inspire.mjs verify` `PASS` — **14 `APPROVED` baselines / `665` frozen SHA-256 artifacts**)
Reference Archive: **`680` SHA-256 verified files** (`575` packs 1–5 + `105` `mini-cad-ui-parity-2026` UI/dialog refs, `0` failures) across `docs/references/mini-cad-*-2026/`
Implementation Status: **`COMPLETE & VERIFIED` (`35/35` contracts + `22/22` AutoCAD 2026 UI Parity checklist `PASS` — `83/83` test files / `998/998` tests + production build `PASS`; see [UI Parity Report](results/mini-cad-ui-parity-verification-2026-11-24.md))**

---

## 1. Frozen Design Baselines (Packs 1–5 — 74 UI Variants & 35 Function Contracts)

All 5 expansion packs build non-destructively atop the approved workspace shell (`CAD-WORKSPACE-B01-MAIN-R2`) and the 8 approved MVP functional baselines (`CAD-FILE-SESSION-B02` through `CAD-LAYERS-ADVANCED-B01`), achieving **100% coverage (`36 / 36` items + 4 practical CNC/CAD utilities)** of the mainstream AutoCAD 2D audit:

| Pack | Screen ID | Frozen Baseline ID | Approved Viewer | Frozen `SPEC.md` | Scope (`UI / Contracts`) | Automated QA |
| --- | --- | --- | --- | --- | --- | --- |
| **Pack 1** | `CAD-PRECISION-UX` | `CAD-PRECISION-UX-B01` | [CAD-PRECISION-UX.html](approved-view/CAD-PRECISION-UX.html) | [SPEC.md](approved/CAD-PRECISION-UX/B01/SPEC.md) | `14` variants / `6` contracts (`51` artifacts) | `230/230` DOM + `13/13` approved viewer `PASS` |
| **Pack 2** | `CAD-MODIFY-CLEANUP` | `CAD-MODIFY-CLEANUP-B01` | [CAD-MODIFY-CLEANUP.html](approved-view/CAD-MODIFY-CLEANUP.html) | [SPEC.md](approved/CAD-MODIFY-CLEANUP/B01/SPEC.md) | `15` variants / `7` contracts (`58` artifacts) | `200/200` DOM + `13/13` approved viewer `PASS` |
| **Pack 3** | `CAD-PATTERN-DRAW` | `CAD-PATTERN-DRAW-B01` | [CAD-PATTERN-DRAW.html](approved-view/CAD-PATTERN-DRAW.html) | [SPEC.md](approved/CAD-PATTERN-DRAW/B01/SPEC.md) | `14` variants / `7` contracts (`52` artifacts) | `149/149` DOM + `13/13` approved viewer `PASS` |
| **Pack 4** | `CAD-ANNOTATE-BLOCKS-PLOT` | `CAD-ANNOTATE-BLOCKS-PLOT-B01` | [CAD-ANNOTATE-BLOCKS-PLOT.html](approved-view/CAD-ANNOTATE-BLOCKS-PLOT.html) | [SPEC.md](approved/CAD-ANNOTATE-BLOCKS-PLOT/B01/SPEC.md) | `15` variants / `7` contracts (`57` artifacts) | `160/160` DOM + `13/13` approved viewer `PASS` |
| **Pack 5** | `CAD-WORKFLOW-COMPLETION` | `CAD-WORKFLOW-COMPLETION-B01` | [CAD-WORKFLOW-COMPLETION.html](approved-view/CAD-WORKFLOW-COMPLETION.html) | [SPEC.md](approved/CAD-WORKFLOW-COMPLETION/B01/SPEC.md) | `16` variants / `8` contracts (`62` artifacts) | `152/152` DOM + `13/13` approved viewer `PASS` |

---

## 2. Complete Contract Inventory (35 Approved Function Contracts)

### Pack 1 — `CAD-PRECISION-UX-B01` (Precision & Speed UX)
1. `F-OSNAP-EXTENDED`: 8-mode running OSNAP (`Endpoint`, `Midpoint`, `Center`, `Intersection`, `Quadrant`, `Perpendicular`, `Tangent`, `Nearest`), `Drafting Settings (OS)`, and One-Shot override.
2. `F-OTRACK-POLAR`: Object Snap Tracking (`F11` `+` acquired markers & virtual alignment intersections) + multi-angle Polar Tracking (`F10`: `90°`, `45°`, `30°`, `15°`).
3. `F-DIRECT-DISTANCE-REPEAT`: Direct Distance Entry (`DDE`), `<angle` lock, and `Spacebar` submit / finish / repeat-last-command habit.
4. `F-GRIPS-DIRECT`: Cold (blue) & hot (red) direct-manipulation grips on unlocked selections; zero grips on locked layers.
5. `F-DYNAMIC-HUD-ALIASES`: Cursor-adjacent Dynamic Input HUD (`F12`) + canonical AutoCAD command alias dispatcher.
6. `F-PRECISION-UX-LIFECYCLE`: Deterministic coordinate precedence & transient-first `Escape` / `Undo` invariants.

### Pack 2 — `CAD-MODIFY-CLEANUP-B01` (Modify, Inquiry & CNC Cleanup)
7. `F-FILLET-CORNER`: `FILLET (F)` with `R > 0` tangent arc & `R = 0` / `Shift`-override sharp corner trim/extend.
8. `F-CHAMFER-BEVEL`: `CHAMFER (CHA)` by `Distance (D1, D2)` and `Angle (L, θ°)`.
9. `F-STRETCH-CROSSING`: `STRETCH (S)` translating crossing-selected vertices while moving enclosed interior holes rigidly.
10. `F-POLYLINE-JOIN-EXPLODE`: `JOIN (J)` / `PEDIT` `Close`/`Open` chaining `LINE`/`ARC`/`LWPOLYLINE` segments (preserving `bulge = tan(Δθ/4)`) and lossless `EXPLODE (X)`.
11. `F-BREAK-LENGTHEN-CURVES`: `BREAK (BR)`, `BREAKATPOINT`, `LENGTHEN (LEN)`, Quick `TRIM` + `Shift`-`EXTEND`, and full-curve `OFFSET`.
12. `F-INQUIRY-MEASURE`: Read-only `MEASUREGEOM` (`Quick`, `DIST`, hole-aware **Net Area & Cut Perimeter**, `LIST`, `ID`).
13. `F-CNC-OVERKILL-CLEANUP`: `OVERKILL` (*Delete Duplicate Objects*) dry-run audit & 1-Undo duplicate/overlap cleanup.

### Pack 3 — `CAD-PATTERN-DRAW-B01` (Pattern & Extended Draw)
14. `F-ARRAY-RECT`: Non-associative `ARRAYRECT (AR)` (`Columns × Rows <= 1000` cap, 1 Undo step).
15. `F-ARRAY-POLAR`: `ARRAYPOLAR` radial/flange array (`Rotate Items` ON/OFF, exact `360°/N` vs `Fill/(N-1)` step math).
16. `F-POLYGON-REGULAR`: `POLYGON (POL)` `3..1024` sides (`Inscribed`, `Circumscribed Across-Flats AF`, `2-Point Edge`).
17. `F-ELLIPSE-ANALYTIC`: DXF-normalized `ELLIPSE (EL)` & Elliptical Arc (`majorAxis` vector + `ratio in (1e-4, 1]`).
18. `F-SPLINE-FIT-CV`: Cubic (`degree = 3`) `SPLINE (SPL)` (`Fit Points` & `Control Vertices`, open or closed).
19. `F-PLINE-ARC-SLOT`: Interactive `PLINE` Line/Arc (`bulge`) mode + sheet-metal oblong `SLOT` (`bulge = 1`).
20. `F-XLINE-RAY-CONSTRUCT`: `[NON-CUT]` infinite `XLINE (XL)` & `RAY` construction guides with `XLINE → RAY → LINE` finite trim promotion.

### Pack 4 — `CAD-ANNOTATE-BLOCKS-PLOT-B01` (Annotations, Blocks, Purge & Plot)
21. `F-TEXT-MTEXT-UNICODE`: UTF-8 Vietnamese `TEXT`/`MTEXT` separating `[NON-CUT]` (`NOTE`/`DIM`) vs `[ETCH-MARK]` (`ETCH`) laser marking.
22. `F-DIMENSIONS-2D`: Metric `ISO-25` `DIMLINEAR`, `DIMALIGNED`, `DIMRADIUS`, `DIMDIAMETER`, `DIMANGULAR`, `DIMORDINATE` on `[NON-CUT]` `DIM`.
23. `F-MLEADER-CALLOUT`: `MLEADER (MLD)` arrowhead + landing shelf fabrication notes.
24. `F-HATCH-ISLANDS`: `HATCH (H)` (`ANSI31`, `ANSI32`, `SOLID`) with automatic interior island exclusion (`evenodd`) and `OSNAP`-ignore.
25. `F-BLOCK-INSERT-EXPLODE`: `BLOCK (B)` definition dialog, `INSERT (I)` transforms, DXF `BLOCKS` intake, and 1-step `EXPLODE` with Layer `0` inheritance.
26. `F-PURGE-UNITS`: Safe `PURGE (PU)` modal + `UNITS (UN)` precision & `Inch → mm (×25.4)` converter.
27. `F-PLOT-EXPORTPDF`: Strictly non-mutating `PLOT (Ctrl+P)` / `EXPORTPDF` vector sheet composer (`ISO A4/A3`, `1:1`/`Fit`, `Monochrome`/Color).

### Pack 5 — `CAD-WORKFLOW-COMPLETION-B01` (Workflow Completion & Gap Closure)
28. `F-CURVES-MECH-MODES`: Mechanical `CIRCLE` `Center-Diameter (Ø)` & `Tan-Tan-Radius (TTR)`, plus `ARC` `Center-Start-End (CSE)` & `Start-End-Radius (SER)`.
29. `F-REFERENCE-ALIGN-TRANSFORMS`: Interactive `SCALE` & `ROTATE` with `Reference (R)` calibration, `Copy (C)` mode, and 2-point-pair `ALIGN (AL)`.
30. `F-CROSS-ENTITY-MIRRTEXT`: Universal transform/grip matrix across all entity types (including bulged polylines) + `MIRRTEXT = 0` readable mirrored text.
31. `F-PLINE-VERTEX-FENCE`: Multi-functional `LWPOLYLINE` grips (`Add/Remove Vertex`, `Convert Line ↔ Arc`) & `TRIM`/`EXTEND` `Fence` batch cutting.
32. `F-BOUNDARY-CONTOUR`: Internal-point `BOUNDARY (BO / BPOLY)` extracting closed outer + island `LWPOLYLINE` contours for CNC cutting.
33. `F-CLIPBOARD-MULTITAB`: Cross-tab CAD clipboard (`COPYCLIP`, `COPYBASE`, `PASTECLIP`, `PASTEBLOCK`) with layer/block auto-merge.
34. `F-SELECTSIMILAR-CENTER-DIMCHAIN`: `SELECTSIMILAR` & `Quick Select (QSELECT)`, `[NON-CUT]` `CENTERMARK`/`CENTERLINE`, and `DIMCONTINUE`/`DIMBASELINE`.
35. `F-FORGIVING-DXF-ACI-LTYPES`: Forgiving customer DXF intake (`R12..2018+` opaque passthrough), full 256 `ACI` color palette, and `CENTER`/`HIDDEN`/`PHANTOM` linetypes (`PLINEGEN = 1`).

---

## 3. Recommended Engineering Implementation Phases & Guardrails

1. **Phase A — Document Model & Forgiving DXF Codec (`packages/core` + `smart-cut-quote/src/components/mini-cad/dxf*.ts`):**
   - Upgrade entity/table schema + AC1009..AC1032 parser/writer for `LWPOLYLINE` `bulge`, `ELLIPSE`, `SPLINE`, `XLINE`/`RAY`, `TEXT`/`MTEXT`, `DIM*`/`MLEADER`/`CENTERMARK`, `HATCH`, `BLOCKS`/`INSERT`, `ACI 1..255` + mechanical linetypes, opaque round-trip passthrough, and CNC `[CUT]` / `[ETCH-MARK]` / `[NON-CUT]` filter.
2. **Phase B — Precision Input, Selection & Multi-Tab Clipboard (Pack 1 + Pack 5 Selection/Clipboard):**
   - Implement 8-mode OSNAP, OTRACK/Polar, DDE + `<angle` + `Spacebar`, Grips (including multi-functional Polyline vertex/arc grips), `F12` Dynamic HUD, aliases, `SELECTSIMILAR`/`QSELECT`, and cross-tab `COPYBASE`/`PASTE`.
3. **Phase C — Extended Curves, Patterns, Modify, Reference Transforms & CNC Cleanup (Pack 2 + Pack 3 + Pack 5 Curves/Transforms/Boundary):**
   - Implement `CIRCLE Ø/TTR`, `ARC CSE/SER`, `POLYGON`, `SLOT`, `ELLIPSE`, `SPLINE`, `ARRAYRECT`/`ARRAYPOLAR`, `XLINE`/`RAY`, universal `MOVE/COPY/ROTATE/MIRROR/SCALE` (`MIRRTEXT=0`, `Reference`, `Copy`, `ALIGN`), `FILLET`/`CHAMFER`, `STRETCH`, `JOIN`/`EXPLODE`, `BREAK`/`LENGTHEN`, `TRIM Fence`, `BOUNDARY`, `MEASUREGEOM`, and `OVERKILL`.
4. **Phase D — Shop Annotations, Blocks, Hygiene & Vector PDF Output (Pack 4 + Pack 5 Centermark/DimChain):**
   - Implement UTF-8 Vietnamese `TEXT`/`MTEXT`, `DIM*` + `DIMCONTINUE`/`DIMBASELINE` + `CENTERMARK`/`CENTERLINE`, `MLEADER`, island-aware `HATCH`, `BLOCK`/`INSERT`, `PURGE`, `UNITS (×25.4)`, and non-mutating `PLOT / EXPORTPDF`.
5. **Clean-Room & Safety Guardrails:**
   - **GPL-3.0 Clean-Room:** Zero QCAD source code copied; implement clean TypeScript/Rust algorithms with explicit tolerances (`EPS = 1e-7 mm`, `ANG_TOL = 1e-9 rad`).
   - **Active Native QA Preservation:** Preserve running QA instances (`12076`, `13832`, `15228`) unless explicitly instructed otherwise.
