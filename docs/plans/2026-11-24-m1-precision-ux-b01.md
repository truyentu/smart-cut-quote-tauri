# Milestone 1 (`CAD-PRECISION-UX-B01`) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Follow `docs/approved/CAD-PRECISION-UX/B01/SPEC.md` and `docs/plans/2026-11-24-mini-cad-5packs-master-plan.md`. Never delete files. Preserve all existing unit tests.

**Goal:** Implement all 6 approved Precision & Speed UX contracts (`F-OSNAP-EXTENDED`, `F-OTRACK-POLAR`, `F-DIRECT-DISTANCE-REPEAT`, `F-GRIPS-DIRECT`, `F-DYNAMIC-HUD-ALIASES`, `F-PRECISION-UX-LIFECYCLE`) plus shared typed CAD entity/bulge foundations.

**Architecture:** Pure geometric modules for 8-mode OSNAP, OTRACK/Polar ray solving, Direct Distance Entry & `<angle` ray locks, and Cold/Hot Grip manipulation, wired into `session.ts`, `MiniCadCanvas.tsx`, and `MiniCad.tsx` while keeping legacy `state.precision` and `SnapSettingsDialog` focus-trap invariants intact.

**Tech Stack:** TypeScript, React 19, React-Konva, Zustand, Vitest.

---

### Task 1: Shared Entity/Bulge Foundation & 8-Mode Extended OSNAP + OTRACK/Polar (`Worker: m1-snap-track`)

**Exclusive File Ownership:**
- Modify: `packages/core/src/lib/dxf-editor/types.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/pointSnap.ts`
- Modify: `smart-cut-quote/src/components/dxf-editor/overlays/SnapIndicator.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/SnapSettingsDialog.tsx`
- Create: `smart-cut-quote/src/components/mini-cad/cadEntities.ts`
- Create: `smart-cut-quote/src/components/mini-cad/bulgeGeometry.ts`
- Create: `smart-cut-quote/src/components/mini-cad/otrackPolar.ts`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/osnapExtended.test.ts`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/otrackPolar.test.ts`

- [ ] **Step 1: Extend core `PolylineVertex` & `SnapType` non-destructively**
  - In `packages/core/src/lib/dxf-editor/types.ts`:
    - Export `PolylineVertex = Point2D & { bulge?: number }` and update `PolylineEntity.vertices: PolylineVertex[]`.
    - Expand `SnapType = 'endpoint' | 'midpoint' | 'center' | 'intersection' | 'quadrant' | 'perpendicular' | 'tangent' | 'nearest' | 'grid'`.
- [ ] **Step 2: Create `cadEntities.ts` & `bulgeGeometry.ts`**
  - Define full discriminated union `AnyCadEntity` covering `LINE`, `CIRCLE`, `ARC`, `POLYLINE` (with `bulge`), `ELLIPSE`, `SPLINE`, `XLINE`, `RAY`, `TEXT`, `MTEXT`, `DIMENSION`, `MLEADER`, `HATCH`, `INSERT`, `CENTERMARK`, `CENTERLINE`, plus `BlockDefinition`, `UnitsConfig` (`unit`, `precision`, `mirrtext`), `ForgivingDxfMeta`, and HMR-safe `WeakMap<Map<string, CADEntity>, CadAuxDocument>` binding helpers (`getCadAuxDocument`, `bindCadAuxDocument`, `inheritCadAuxDocument`).
  - Implement `bulgeGeometry.ts`: `bulgeToArc(p1, p2, bulge)` (`R = chord * (1 + b^2) / (4 * |b|)`), `arcToBulge(sweepSigned)` (`Math.tan(sweepSigned / 4)`), `sampleBulgedPolyline(vertices, closed, segmentsPerArc = 32)`, `pointToBulgedSegmentDistance`, `bulgedPolylineAreaAndPerimeter`.
- [ ] **Step 3: Implement 8-Mode `pointSnap.ts` (`F-OSNAP-EXTENDED`)**
  - Modes: `endpoint`, `midpoint`, `center`, `intersection`, `quadrant`, `perpendicular`, `tangent`, `nearest`.
  - Keep `pointSnapModes: PointSnapMode[] = ['endpoint', 'midpoint', 'center', 'intersection', 'quadrant', 'perpendicular', 'tangent', 'nearest']`.
  - Signature: `pointSnap(point: Point2D, entities: CADEntity[], zoom: number, modes: readonly PointSnapMode[], options?: { aperturePx?: number; basePoint?: Point2D | null; ignoreHatch?: boolean }): SnapResult | null`.
  - Default `aperturePx = options?.aperturePx ?? 8` (preserves `selectionSnap.test.tsx` 8px assertions; UI extended snap passes `aperturePx` or `8..10`).
  - `INT`: true 2D intersections across `LINE`, `CIRCLE`, `ARC`, `POLYLINE` segments (including bulged arcs!), skipping parallel/coincident pairs (`|det| <= 1e-9`).
  - `QUA`: `0°, 90°, 180°, 270°` on `CIRCLE` and within CCW sweep (`±1e-9 rad`) on `ARC`.
  - `PER`: requires `options?.basePoint`; foot onto `LINE`/`POLYLINE` segment `[0,1]` or radial line through `CIRCLE`/`ARC` center within sweep, with `dist(basePoint, foot) > 1e-7 mm`.
  - `TAN`: requires `options?.basePoint` with `dist(basePoint, center) > r + 1e-7 mm`; emits tangent touchpoints filtered to `ARC` sweep.
  - `NEA`: closest point on visible curve; evaluated strictly **after** exact modes (`END`..`TAN`) so `NEA` never masks an exact candidate within aperture!
  - Tie-breaking (`< 0.25 px` screen distance): mode priority `endpoint > midpoint > center > intersection > quadrant > perpendicular > tangent`, then draw order. Skip `HATCH` entities when `ignoreHatch !== false`.
- [ ] **Step 4: Update `SnapIndicator.tsx` & `SnapSettingsDialog.tsx`**
  - Add canonical visual markers in `SnapIndicator.tsx` for `quadrant` (`◇`), `perpendicular` (`∟`), `tangent` (`○̄`), `nearest` (`⋈`).
  - Upgrade `SnapSettingsDialog.tsx` (`Drafting Settings`): keep `Endpoint` checkbox as the very first `<input>` and `[Cancel] [Apply]` as the final two `<button>` elements (`Apply` last!) so focus-trap tests in `selectionSnap.test.tsx` pass 100%; support optional props for `snapEnabled`, `otrackEnabled`, `polarEnabled`, `polarAngle` (`90 | 45 | 30 | 15`), `dynHudEnabled`, `snapOverride`, plus `Select All` and `Clear All` buttons.
- [ ] **Step 5: Implement `otrackPolar.ts` (`F-OTRACK-POLAR`)**
  - Up to 2 acquired `+` points (FIFO replacement when a 3rd distinct point is acquired; re-acquiring within `8 CSS px` removes that point).
  - Orthogonal alignment rays (`0°, 90°, 180°, 270°`) + Polar increment rays when Polar is ON; projects cursor within `8 CSS px` of ray and snaps to virtual two-ray `Tracking Intersection` within `10 CSS px` (`+×`).
  - Polar Tracking (`90°, 45°, 30°, 15°`) angular capture within `±4°` when `dist > 1e-7 mm`, returning `{ point, rayAngleDeg, distance, kind: 'polar' | 'otrack-ray' | 'otrack-intersection' }`.
- [ ] **Step 6: Write unit tests (`osnapExtended.test.ts`, `otrackPolar.test.ts`) and verify with Vitest.**

---

### Task 2: Direct Distance Entry, `<Angle` Lock, Aliases, Cold/Hot Grips & Dynamic HUD (`Worker: m1-grips-dde-hud`)

**Exclusive File Ownership:**
- Create: `smart-cut-quote/src/components/mini-cad/ddeInput.ts`
- Create: `smart-cut-quote/src/components/mini-cad/gripsController.ts`
- Create: `smart-cut-quote/src/components/mini-cad/DynamicHud.tsx`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/ddeAliases.test.ts`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/gripsDirect.test.ts`

- [ ] **Step 1: Implement `ddeInput.ts` (`F-DIRECT-DISTANCE-REPEAT` & `F-DYNAMIC-HUD-ALIASES`)**
  - `parseAngleLock(text)`: matches `^<\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))$` with `|θ| <= 3600`, normalizing mod `360°` into unit ray `(cos θ, sin θ)`.
  - `resolveDirectDistance(text, basePoint, targetVector)`: accepts finite positive scalar `1e-7 < d <= 1e6` (rejecting `<= 1e-7`, negative, `NaN`, `Infinity`, `> 1e6`, or `||v|| <= 1e-7` with explicit Vietnamese error messages without mutating history).
  - `resolveCommandAlias(token)`: maps canonical aliases (`E`/`ERASE`, `CP`, `MA`/`MATCHPROP`, `LAYISO`, `LAYUNISO`, `LAYOFF`, `LAYON`, `PR`/`CH`/`MO`/`PROPERTIES`, `OS`/`OSNAP`/`DSETTINGS`, `Z`/`ZOOM`/`ZE`).
- [ ] **Step 2: Implement `gripsController.ts` (`F-GRIPS-DIRECT`)**
  - Computes Cold Grips (blue `□`) when idle in `SELECT` for `1..50` selected entities:
    - **Zero grips** for entities on `Locked` layers, `Xref` layers, hidden/isolated-out layers, or entity `locked === true`.
    - `LINE`: `start`, `end`, `midpoint`.
    - `CIRCLE`: `center`, 4 `quadrants` `(cx±r, cy)`, `(cx, cy±r)`.
    - `ARC`: `center`, `start`, `mid-arc`, `end`.
    - `POLYLINE`: each vertex $V_i$ and each segment midpoint $M_i$ (arc mid-point if segment has `|bulge| > 1e-9`).
  - Clicking a cold grip within `8 CSS px` promotes it to active **Hot Grip** (red `■`, `basePoint = grip.point`):
    - Computes live ghost entity preview on pointer move / DDE / `<angle` / coordinate input.
    - Enforces geometry guards (`LINE` length `> 1e-7`, `CIRCLE`/`ARC` `1e-7 < r <= 1e6`, `ARC` sweep `∈ (1e-4, 2π - 1e-4)`, `POLYLINE` adjacent vertices `> 1e-7`).
    - Movement `<= 1e-9 mm` exits cleanly without pushing Undo; valid target commits **1 atomic Undo entry** preserving `id`, `layer`, raw `color`/`lineType`/`lineWeight`, and metadata! `Escape` restores pre-drag state without touching `dirty`/`Undo`/`Redo`.
- [ ] **Step 3: Implement `DynamicHud.tsx` (`F-DYNAMIC-HUD-ALIASES`)**
  - Compact floating badge near cursor clamped inside viewport `[8..width-8, 8..height-8]`, rendered when `dynHudEnabled` (`F12`, default `ON`) and cursor is inside viewport during an active command or hot grip.
  - Displays active prompt (`LINE · Điểm tiếp theo`), live `L` (mm) + `∠θ°` (or WCS `X, Y`), and mirrored `#command-input` token.
- [ ] **Step 4: Write unit tests (`ddeAliases.test.ts`, `gripsDirect.test.ts`) and verify with Vitest.**

---

### Task 3: Pack 1 Session, Canvas & Workspace Integration (`Worker: m1-integrator`)

**Exclusive File Ownership:**
- Modify: `smart-cut-quote/src/components/mini-cad/session.ts`
- Modify: `smart-cut-quote/src/components/mini-cad/MiniCadCanvas.tsx`
- Modify: `smart-cut-quote/src/pages/MiniCad.tsx`
- Modify: `smart-cut-quote/src/pages/MiniCad.css`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/precisionUxIntegration.test.tsx`

- [ ] **Step 1: Wire `session.ts` (`F-PRECISION-UX-LIFECYCLE`)**
  - Keep `state.precision` strictly `{ direction: 'none' | 'ortho' | 'polar', gridSnap: boolean }`.
  - Add top-level session state fields: `polarAngle: 90 | 45 | 30 | 15`, `polarSoftSnap: boolean`, `otrackEnabled: boolean`, `otrackPoints: Point2D[]`, `dynHudEnabled: boolean`, `angleLockDeg: number | null`, `cursorWorld: Point2D | null`, `lastRepeatableCommand: string | null`, `hotGrip: HotGripState | null`.
  - Enforce 7-level coordinate precedence: `Explicit coord` → `<θ + DDE` → `DDE along constrained vector` → `One-Shot OSNAP` → `Running exact OSNAPs then NEA` → `OTRACK / Polar / Ortho / Grid` → `Unconstrained WCS`.
  - Enforce transient-first `Escape` & `Undo` peeling order (`SnapSettings` → `inputText / angleLock` → `Hot Grip` → `OTRACK / active tool` → `selection`).
  - Wire aliases (`E`, `CP`, `MA`, `LAYISO`, `LAYUNISO`, `LAYOFF`, `LAYON`, `PR`, `OS`, `Z`) and `Spacebar` repeat-last-command / active submit.
- [ ] **Step 2: Wire `MiniCadCanvas.tsx`, `MiniCad.tsx` & `MiniCad.css`**
  - Render Cold Grips (blue squares), Hot Grip (red square + ghost entity preview), OTRACK `+` markers & dashed alignment rays, Polar dashed ray, `<angle` locked ray, and `<DynamicHud />`.
  - Add `F11` (`OTRACK`), `F12` (`DYN`), Polar angle selector (`90°`, `45°`, `30°`, `15°`), and `Spacebar` handling in `MiniCad.tsx` statusbar & keyboard listener.
- [ ] **Step 3: Write `precisionUxIntegration.test.tsx` and run full `vitest`, `tsc --noEmit`, and `npm run build:no-obfuscate`.**
