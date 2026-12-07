# SmartCut Mini CAD 2D — Precision & Speed UX Specification (B01 Draft)

Status: **NOT_REVIEWED — Design & workflow specification for user review only; not an implementation claim.**
Screen ID: `CAD-PRECISION-UX`
Proposed Baseline ID: `CAD-PRECISION-UX-B01`
Date: `2026-11-23`

## 1. Purpose and Scope Boundary

`CAD-PRECISION-UX` (Pack 1 of the 4-pack Mainstream 2D CAD Expansion) upgrades SmartCut MiniCAD's everyday drafting speed, geometric snap completeness, tracking aids, direct grip manipulation, and keyboard/command-line ergonomics while preserving the approved workspace shell (`CAD-WORKSPACE-B01-MAIN-R2`, `APPROVED` layout) and remaining backward-compatible with `CAD-SELECTION-SNAP-UNDO-B01`, `CAD-DRAW-B01`, `CAD-MODIFY-B01`, `CAD-LAYERS-PROPERTIES-B01`, `CAD-DRAW-CURVES-B01`, `CAD-MODIFY-TRANSFORMS-B01-R2`, and `CAD-LAYERS-ADVANCED-B01`.

In scope for `CAD-PRECISION-UX-B01`:
1. **`F-OSNAP-EXTENDED`** — Expand running Object Snaps (`F3`), the `Snap Settings` dialog (`OS` / `DSETTINGS` — `Select All`, `Clear All`, `Apply`, `Cancel`), and one-shot `Next Point` overrides from 3 modes (`Endpoint`, `Midpoint`, `Center`) to 8 modes by adding `Intersection` (`INT`), `Perpendicular` (`PER`), `Quadrant` (`QUA`), `Tangent` (`TAN`), and optional `Nearest` (`NEA`, default OFF), each with its canonical AutoSnap geometric marker and tooltip.
2. **`F-OTRACK-POLAR`** — Add per-tab `Object Snap Tracking (F11)` (up to 2 acquired `+` reference points, dashed alignment rays, and virtual ray intersections) and upgrade `Polar Tracking (F10)` from fixed `90°` to selectable WCS increment angles (`90°`, `45°`, `30°`, `15°`), mutually exclusive with `Ortho (F8)`.
3. **`F-DIRECT-DISTANCE-REPEAT`** — Enable Direct Distance Entry (DDE: cursor/tracking direction vector from active `basePoint` + positive distance + `Enter`/`Space`), `<angle` directional ray lock (e.g. `<30`), and `Spacebar` dual-mode ergonomics (`Submit/Finish` inside active prompts when no free-text draft conflicts; `Repeat Last Command` when idle in `SELECT`).
4. **`F-GRIPS-DIRECT`** — Render cold (blue) and hot (red) direct-manipulation grips in idle `SELECT` state for unlocked, visible supported entities (`LINE`, `CIRCLE`, `ARC`, `LWPOLYLINE`), supporting direct stretch/resize/move with live preview, OSNAP/OTRACK/Polar/DDE input, `Escape` cancel, and single-transaction Undo/Redo commit.
5. **`F-DYNAMIC-HUD-ALIASES`** — Provide an optional `Dynamic Input (F12)` cursor HUD synced two-way with the bottom Command Input, plus canonical command-line aliases (`E`/`ERASE`, `CP`, `MA`/`MATCHPROP`, `LAYISO`/`LAYUNISO`, `LAYOFF`/`LAYON`, `PR`/`CH`/`MO`/`PROPERTIES`, `OS`/`DSETTINGS`, `Z`/`ZOOM`).
6. **`F-PRECISION-UX-LIFECYCLE`** — Enforce deterministic coordinate precedence, input tolerances, transient-first `Escape`/`Undo` cancellation order, and strict view/settings vs. document-history separation.

Out of scope / deferred to Packs 2–4 or later phases:
- `FILLET`, `CHAMFER`, `STRETCH` (crossing-window command), `BREAK`, `JOIN`, `EXPLODE`, `BOUNDARY`, `OVERKILL` (Pack 2).
- `POLYGON`, `ELLIPSE`, `SPLINE`, `ARRAYRECT`/`ARRAYPOLAR`, `HATCH`, `MEASUREGEOM`/`DIST`/`AREA` (Pack 3).
- `DIMLINEAR`/`DIMALIGNED`/`DIMANGULAR`/`DIMRADIUS`/`DIMDIAMETER`, `TEXT`/`MTEXT`, `MLEADER`, `BLOCK`/`INSERT`, `PLOT`/PDF (Pack 4).
- 3D Object Snaps (`F4`), apparent 3D intersections, custom UCS orientation, parametric geometric constraints, multi-functional grip arc-conversion menus, and `.pgp` external alias file import.

---

## 2. Reference Provenance Summary

Full file-level provenance, URLs, SHA-256 digests (`94` archived files, `0` failures), and observed vs. proposed notes are documented in [SOURCE_MAP.md](SOURCE_MAP.md) and [SOURCE_MANIFEST.json](source/SOURCE_MANIFEST.json):
- **Autodesk AutoCAD 2026 Offline Archive (`docs/references/mini-cad-precision-ux-2026/autodesk/`)**: `OSNAP-TAB.htm` (`PUX-E01`), `ABOUT-OTRACK.htm` (`PUX-E02`), `POLAR-TAB.htm` (`PUX-E03`), `DYNAMIC-INPUT-TAB.htm` & `ABOUT-DYNAMIC-INPUT.htm` (`PUX-E04`), `ABOUT-GRIPS.htm` (`PUX-E05`), `ABOUT-DISTANCES.htm`, `SHORTCUT-KEYS.htm`, `COMMAND-ALIASES.htm`, `ZOOM-CMD.htm`, and `LAYISO.htm`/`LAYUNISO.htm`/`LAYOFF.htm`/`LAYON.htm` (`PUX-E06`).
- **QCAD Pinned Commit `887bcfe9c0ebc9aec0a91ab01c2345f3fc7c3fa9` (`docs/references/mini-cad-precision-ux-2026/qcad/`)**: `SnapIntersection.js`, `SnapPerpendicular.js`, `SnapTangential.js`, `SnapCenter.js`, `SnapMiddle.js` — audited strictly for 2D candidate selection and base-point edge cases (GPL-3.0 reference only; zero code copied).

---

## 3. Function Contracts

### 3.1 `F-OSNAP-EXTENDED` — Extended Object Snaps & Drafting Settings (`F3` / `OS`)

1. **Supported Modes & Canonical AutoSnap Markers**:
   | Mode ID | Alias / Token | Running Default | Geometric Marker | Candidate Definition (`WCS XY`, `mm`) |
   | --- | --- | --- | --- | --- |
   | `endpoint` | `END` | `ON` | Green/Cyan Square (`□`) | Start/end vertices of `LINE`, `ARC`, and `LWPOLYLINE` segments. |
   | `midpoint` | `MID` | `ON` | Triangle (`△`) | Midpoint of `LINE` segment, `LWPOLYLINE` segment, or mid-sweep point of `ARC`. |
   | `center` | `CEN` | `ON` | Circle (`○`) | Center `(cx, cy)` of `CIRCLE` or `ARC` (triggered near curve rim or center within aperture). |
   | `intersection` | `INT` | `ON` | Cross (`×`) | True 2D intersection between any pair of distinct visible curves (`LINE`, `CIRCLE`, `ARC`, `LWPOLYLINE` segments). Parallel/coincident pairs (`|det| <= 1e-9`) do not emit false intersections. |
   | `quadrant` | `QUA` | `ON` | Diamond (`◇`) | Cardinal WCS angles `0°`, `90°`, `180°`, `270°` on `CIRCLE`; on `ARC`, included iff angle lies within CCW `[start, end]` sweep (`±1e-9 rad`). |
   | `perpendicular` | `PER` | `OFF` (selectable) | Right-angle (`∟`) | Requires active `basePoint`. Foot of perpendicular from `basePoint` onto `LINE`/`LWPOLYLINE` segment (within segment parameter `[0, 1]`) or radial line through `CIRCLE`/`ARC` center (within arc sweep), provided distance from `basePoint` to foot `> 1e-7 mm`. |
   | `tangent` | `TAN` | `OFF` (selectable) | Circle + Top Bar (`○̄`) | Requires active `basePoint` outside `CIRCLE`/`ARC` (`dist(basePoint, center) > r + 1e-7 mm`). Emits up to two tangent touchpoints `T_1, T_2` filtered to arc sweep. |
   | `nearest` | `NEA` | `OFF` | Hourglass (`⋈`) | Closest point from cursor onto any visible curve within aperture. Always evaluated **after** exact snaps (`END`, `MID`, `CEN`, `INT`, `QUA`, `PER`, `TAN`) so `NEA` never masks an exact snap within aperture. |

2. **Aperture, Eligibility & Tie-Breaking**:
   - Snap aperture is `10 CSS px` in screen space (`<= 10 px` required to capture).
   - Visible entities on **unlocked or locked** local/xref layers are eligible read-only snap references; entities on `Off`, `Frozen`, or view-isolated-out (`LAYISO`) layers are never snapped.
   - Among exact modes (`END`..`TAN`) within aperture, the candidate with smallest screen-space Euclidean distance wins (ties `< 0.25 px` broken by mode order in the table above, then entity draw order). `NEA` is considered only if no exact active mode matched within `10 CSS px`.

3. **Drafting Settings Dialog (`OS` / `DSETTINGS` / Snap Settings button) & One-Shot Override**:
   - Exposes `Object Snap On (F3)`, `Object Snap Tracking On (F11)`, checkboxes for all 8 modes, `Select All`, `Clear All`, `One-Shot Next Point` selector (`None` or a single mode), `Polar Tracking (F10)` toggle + angle dropdown (`90°`, `45°`, `30°`, `15°`), and `Dynamic Input (F12)` toggle.
   - `Apply` commits staged settings to per-tab view state; `Cancel` / `Escape` restores pre-dialog settings. Neither marks the document dirty nor alters Undo/Redo.
   - A `One-Shot Next Point` override applies to the single next point pick (even if `F3` is currently `OFF` or that mode is unchecked in running snaps) and clears automatically upon point acceptance or `Escape`.

---

### 3.2 `F-OTRACK-POLAR` — Object Snap Tracking (`F11`) & Polar Tracking (`F10`)

1. **Object Snap Tracking (`F11`)**:
   - Per-tab statusbar toggle (`OTRACK F11`). Acquiring new reference points requires `OSNAP F3` to be `ON` (or an active one-shot OSNAP).
   - During any active point prompt (or hot grip drag), pausing/acquiring an OSNAP candidate registers an **acquired tracking point** rendered as a small cyan `+` cross:
     - Up to **2** acquired points are retained concurrently (FIFO replacement if a 3rd distinct point is acquired; re-hovering/toggling an existing `+` within `8 CSS px` removes that acquired point).
     - Each acquired point projects dashed alignment rays (`0°`, `90°`, `180°`, `270°` orthogonal rays by default, plus active Polar increment rays when `Polar F10` is `ON`).
     - When cursor is within `8 CSS px` of an alignment ray, cursor projects onto that ray; when two rays from two acquired points intersect within `10 CSS px` of cursor, cursor snaps to the exact **Tracking Intersection** (`+×` marker, tooltip `Tracking Intersection: X, Y`).
   - All acquired `+` points clear automatically when a point is accepted, tool changes, or `Escape` is pressed.

2. **Configurable Polar Tracking (`F10`)**:
   - Per-tab statusbar toggle (`Polar F10`) with selectable WCS absolute increment angle $\Delta\theta \in \{90^\circ, 45^\circ, 30^\circ, 15^\circ\}$.
   - **Mutual Exclusion with `Ortho (F8)`**: Enabling `Polar F10` automatically turns `Ortho F8` `OFF`; enabling `Ortho F8` automatically turns `Polar F10` `OFF`. Both may be `OFF` simultaneously (free-angle cursor).
   - When `Polar F10` is `ON` and a command has an active `basePoint`, rays at integer multiples $k \cdot \Delta\theta$ ($0^\circ \le k \cdot \Delta\theta < 360^\circ$) capture the cursor when angular deviation $|\theta_{\text{cursor}} - k \cdot \Delta\theta| \le 4^\circ$ and radial distance $> 1\text{e-}7\text{ mm}$, displaying a dashed polar alignment ray and tooltip `Polar: d < θ°`.

---

### 3.3 `F-DIRECT-DISTANCE-REPEAT` — Direct Distance Entry, `<Angle` Lock & `Spacebar`

1. **Direct Distance Entry (DDE)**:
   - Valid whenever the active prompt expects a geometric target point relative to a known `basePoint` (`LINE` next point, `PLINE` next vertex, `CIRCLE` radius point, `ARC` 2nd/3rd point, `MOVE`/`COPY` destination, `ROTATE`/`SCALE` reference, or active **Hot Grip** target).
   - Let $\mathbf{v} = \mathbf{p}_{\text{constrained}} - \mathbf{p}_{\text{base}}$ be the current constrained preview vector (incorporating `<angle` lock, OSNAP, OTRACK, Polar, or Ortho).
   - If the user enters a single finite scalar $d$ (`1e-7 < d <= 1e6` mm, no comma and no `@` prefix) and presses `Enter` or `Space`:
     - If $\|\mathbf{v}\| \le 1\text{e-}7\text{ mm}$, reject with inline message (`Di chuyển con trỏ hoặc khóa góc <θ trước khi nhập khoảng cách trực tiếp`) without mutating document or history.
     - Otherwise resolve exact point $\mathbf{p} = \mathbf{p}_{\text{base}} + d \cdot (\mathbf{v} / \|\mathbf{v}\|)$.
   - Zero, negative (`d <= 1e-7`), `NaN`, `Infinity`, or `> 1e6 mm` distances are rejected inline before commit; active command/`basePoint` and Redo stack remain intact.

2. **Directional `<Angle` Override**:
   - Entering `<θ` (where `θ` is finite degrees in `[-3600, 3600]`, normalized mod `360°`) during an active `basePoint` prompt sets a temporary **angle lock** $\hat{\mathbf{u}} = (\cos\theta, \sin\theta)$ for the current point step:
     - Live rubber-band preview projects cursor onto the infinite ray through `basePoint` along $\hat{\mathbf{u}}$.
     - Typing a positive DDE scalar `d` next resolves $\mathbf{p}_{\text{base}} + d \hat{\mathbf{u}}$ and clears the temporary `<θ` lock once that point is committed (or on `Escape`).

3. **`Spacebar` Dual-Mode Ergonomics**:
   - **Active Prompt Submit / Finish**: When an interactive command or hot grip is active, pressing `Space` submits the current command-input token (DDE, coordinate, `<angle`, or option keyword), or finishes `LINE`/`PLINE` when the input buffer is empty and at least 1 segment has been placed.
   - **Idle Repeat-Last-Command**: When in idle `SELECT` mode with an empty `#command-input` and no open modal dialog, pressing `Space` (or `Enter`) re-invokes `lastRepeatableCommand`, preserving selection if the repeated Modify command accepts pre-selection.

---

### 3.4 `F-GRIPS-DIRECT` — Cold & Hot Direct-Manipulation Grips

1. **Grip Visibility & Safety Guards**:
   - Displayed only when active tool is `SELECT`, no modal/staged form is blocking, and between `1` and `50` visible entities are selected.
   - **Locked / Xref / Unsupported Guard**: Entities on `Locked` layers, `Xref` layers, hidden/isolated-out layers, or preserve-only entity kinds render **zero grips** (selection highlight and read-only Properties inspection remain available).

2. **Grip Handles & Geometric Semantics**:
   | Entity Kind | Cold Grip Handles (Blue `□`) | Hot Grip Action (Red `■` on click) | Validation Guard |
   | --- | --- | --- | --- |
   | `LINE` | Start `(x1, y1)`, End `(x2, y2)`, Midpoint `((x1+x2)/2, (y1+y2)/2)` | Endpoint stretches that vertex keeping opposite endpoint fixed; Midpoint translates both endpoints by $\Delta = \mathbf{p}_{\text{target}} - \mathbf{p}_{\text{mid}}$. | Resulting length must remain `> 1e-7 mm`. |
   | `CIRCLE` | Center `(cx, cy)`, 4 Quadrants `(cx±r, cy)`, `(cx, cy±r)` | Center translates `(cx, cy)` preserving `r`; Quadrant sets $r' = \|\mathbf{p}_{\text{target}} - \mathbf{c}\|$ preserving center. | `1e-7 < r' <= 1e6 mm`. |
   | `ARC` | Center `(cx, cy)`, Start, Mid-arc, End | Center translates `(cx, cy)` preserving `r, start, end`; Start/End/Mid updates circular arc geometry preserving non-collinear valid CCW sweep. | `1e-7 < r' <= 1e6 mm`, sweep $\in (1\text{e-}4, 2\pi - 1\text{e-}4)$. |
   | `LWPOLYLINE` | Each vertex $V_i$, each segment midpoint $M_i$ | Vertex grip moves $V_i$ to $\mathbf{p}_{\text{target}}$; Midpoint grip translates segment $(V_i, V_{i+1})$ by $\Delta = \mathbf{p}_{\text{target}} - M_i$. | Adjacent vertices cannot collapse to `<= 1e-7 mm`. |

3. **Transaction & Cancel Semantics**:
   - Clicking a cold grip promotes it to the single active **Hot Grip** (`basePoint = gripOrigin`), showing dashed ghost preview, live `F12` dimension/angle HUD, full OSNAP/OTRACK/Polar/Ortho/DDE/coordinate input.
   - Accepting target point commits **one atomic Undo entry** preserving entity `id`, `layer`, raw `color`/`linetype`/`lineweight`, and opaque DXF/DWG metadata, then returns to cold grips on the updated selection (unless movement is a no-op `<= 1e-9 mm`, which cleanly exits hot grip without pushing history).
   - Pressing `Escape` while a grip is hot cancels the drag, restores exact pre-drag geometry, keeps selection cold-gripped, and leaves `dirty`, `Undo`, and `Redo` untouched.

---

### 3.5 `F-DYNAMIC-HUD-ALIASES` — Dynamic Input HUD (`F12`) & Command Aliases

1. **Dynamic Input (`F12`) Cursor HUD**:
   - Per-tab statusbar toggle (`DYN F12`, default `ON`; keyboard shortcut `F12`).
   - When `ON` and cursor is inside the viewport during an active command or hot grip, displays a compact non-occluding floating badge clamped inside viewport bounds showing:
     - **Dynamic Prompt**: active command & expected input (e.g. `LINE · Điểm tiếp theo`).
     - **Dimension / Pointer Readout**: live distance `L` (mm) and angle `∠θ°` when `basePoint` exists, or WCS `X, Y` before first point.
     - **Mirrored Input Box**: reflects current `#command-input` token in real time.
   - Turning `F12` `OFF` hides only the floating cursor HUD; bottom Command Line, two-phase `Preview` / `Accept`, and statusbar coordinates continue unchanged.

2. **Canonical Command-Line Aliases**:
   | Typed Alias(es) | Dispatched Action | Notes / Safety |
   | --- | --- | --- |
   | `E`, `ERASE` | Erase selected unlocked visible entities | Atomic single Undo entry; refuses/skips locked entities with clear feedback. |
   | `CP` (plus `CO`, `COPY`) | Activate `COPY` | Parity with AutoCAD users who type `CP` or `CO`. |
   | `MA`, `MATCHPROP` | Activate `Match Properties` | Integrates with `CAD-LAYERS-ADVANCED-B01` workflow. |
   | `LAYISO`, `LAYUNISO` | Isolate selected layers / Restore view mask | View-only mask; never mutates layer Off/Freeze flags or Undo stack. |
   | `LAYOFF`, `LAYON` | Turn selected entity's layer `Off` / Turn all `Off` layers `On` | Refuses turning `Off` the current active layer; undoable layer-state op. |
   | `PR`, `CH`, `MO`, `PROPERTIES` | Focus / reveal Properties inspector (`Ctrl+1` parity) | View focus action; non-dirty. |
   | `OS`, `OSNAP`, `DSETTINGS` | Open `Snap Settings` (`Drafting Settings`) dialog | View/settings dialog; non-dirty. |
   | `Z`, `ZOOM`, `ZE` | Zoom Extents / Fit to View | Camera-only action; non-dirty. |

---

### 3.6 `F-PRECISION-UX-LIFECYCLE` — Precedence, Validation & Undo/Redo Invariants

1. **Coordinate Resolution Precedence** (highest to lowest):
   1. Explicit typed coordinate (`x,y`, `#x,y`, `@dx,dy`, `@d<θ`).
   2. Active `<θ` angle lock + positive DDE scalar `d` (or cursor projected onto `<θ` ray on click).
   3. Positive DDE scalar `d` along current constrained cursor vector.
   4. One-shot `Next Point` OSNAP override within `10 CSS px`.
   5. Active running exact OSNAPs (`END`, `MID`, `CEN`, `INT`, `QUA`, `PER`, `TAN`) within `10 CSS px`, followed by `NEA` if enabled.
   6. OTRACK (`F11`) virtual intersection / alignment ray (`8 CSS px`), then Polar (`F10`, `±4°`) or Ortho (`F8`), then Grid Snap (`F9`).
   7. Unconstrained WCS cursor point.

2. **Transient-First Cancel (`Escape` & `Undo`)**:
   - `Escape` peels off one transient layer at a time without touching committed history:
     1. Close `Snap Settings` modal without applying changes.
     2. Clear unaccepted `#command-input` draft / error / `<angle` lock.
     3. Cancel active **Hot Grip** drag and restore pre-grip geometry.
     4. Clear acquired OTRACK `+` points / cancel active Draw or Modify tool back to `SELECT`.
     5. Clear current entity selection.
   - Pressing `Undo` (`Ctrl+Z` / ribbon `Undo`) while any transient state (2–4) is active cancels that transient state first; only when idle in `SELECT` with no transient preview does `Undo` pop the last committed geometry/layer transaction.

3. **Clean / Dirty & Redo Preservation**:
   - `F3`, `F8`, `F9`, `F10`, `F11`, `F12`, Polar angle changes, `Snap Settings` Apply/Cancel, one-shot OSNAP selection, OTRACK `+` acquisition, cold/hot grip hover or `Escape`, `LAYISO`/`LAYUNISO`, `Z`/`PR`, and rejected invalid inputs **never** flip `dirty` to `true` and **never** clear `Redo`.
   - Only committed entity mutations push to `Undo`, clear `Redo`, and recompute `dirty` against the saved revision snapshot.

---

## 4. Visual Variants & Verification Matrix (`draft.html`)

| Variant ID | Query `?state=` | Demonstrated Contract(s) | Primary Source Anchor |
| --- | --- | --- | --- |
| `ready` | `?state=ready` | Workspace shell + Statusbar (`OSNAP F3`, `OTRACK F11`, `Polar F10 · 30°`, `DYN F12`) | `PUX-E01`, `PUX-E04` |
| `osnap-dialog` | `?state=osnap-dialog` | `F-OSNAP-EXTENDED`, `F-OTRACK-POLAR` — 8-mode Drafting Settings modal, `Select All` / `Clear All`, Next-Point override | `PUX-E01`, `PUX-E03` |
| `osnap-int-tan` | `?state=osnap-int-tan` | `F-OSNAP-EXTENDED` — Live `Intersection (×)` & `Tangent (○̄)` AutoSnap markers during `LINE` | `PUX-E01` |
| `osnap-per-qua` | `?state=osnap-per-qua` | `F-OSNAP-EXTENDED` — Live `Perpendicular (∟)` & `Quadrant (◇)` AutoSnap markers | `PUX-E01` |
| `otrack-rays` | `?state=otrack-rays` | `F-OTRACK-POLAR` — Two acquired `+` points, dashed alignment rays & virtual `Tracking Intersection` | `PUX-E02` |
| `polar-angles` | `?state=polar-angles` | `F-OTRACK-POLAR` — `Polar F10` at `30°` increment ray, `Ortho F8` mutual exclusion | `PUX-E03` |
| `dde-angle-lock` | `?state=dde-angle-lock` | `F-DIRECT-DISTANCE-REPEAT` — `<30` directional ray lock + `55` mm Direct Distance Entry preview | `PUX-E06` |
| `space-repeat` | `?state=space-repeat` | `F-DIRECT-DISTANCE-REPEAT` — `Spacebar` submit & idle repeat-last-command (`LINE`) | `PUX-E06` |
| `grips-cold` | `?state=grips-cold` | `F-GRIPS-DIRECT` — Blue cold grips on selected `LINE` + `CIRCLE` (endpoints, midpoint, center, quadrants) | `PUX-E05` |
| `grips-hot-stretch` | `?state=grips-hot-stretch` | `F-GRIPS-DIRECT` — Red hot quadrant grip stretching `CIRCLE` radius `18 → 28 mm` with live HUD | `PUX-E05` |
| `grips-locked-guard` | `?state=grips-locked-guard` | `F-GRIPS-DIRECT`, `F-OSNAP-EXTENDED` — Locked `REF` entity selected with zero grips & read-only guard | `PUX-E05` |
| `dyn-hud-aliases` | `?state=dyn-hud-aliases` | `F-DYNAMIC-HUD-ALIASES` — `F12` floating cursor HUD + `LAYISO` / `MA` / `E` / `CP` / `OS` command aliases | `PUX-E04`, `PUX-E06` |
| `dde-error-guard` | `?state=dde-error-guard` | `F-DIRECT-DISTANCE-REPEAT`, `F-PRECISION-UX-LIFECYCLE` — Invalid negative/zero DDE rejected without clearing `Redo` | `PUX-E06` |
| `history` | `?state=history` | `F-PRECISION-UX-LIFECYCLE`, `F-GRIPS-DIRECT` — Atomic grip + DDE commit, `Undo` and `Redo` preserving IDs/metadata | `PUX-E05`, `PUX-E06` |
