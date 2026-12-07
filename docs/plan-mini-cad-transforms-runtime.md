# Modify Transforms Runtime Implementation Plan

> Execute inline with executing-plans. User prohibits agents; retain the current dirty workspace, byte backups, existing source fixtures and Git index. No commit, installation, native rebuild or source-file write.

**Goal:** Implement approved CAD-MODIFY-TRANSFORMS B01-R2 Rotate/Mirror/uniform Scale in the bounded local Mini CAD session.

**Architecture:** Pure analytical transform functions validate the whole selected set and return unchanged-ID candidate entities. A dedicated controller owns parameters, selection/Map/layer revision guards, point acquisition, preview and Mirror erase confirmation. Session commits one immutable history snapshot; only Mirror allocates fresh IDs. The panel and canvas integrate existing selection/snap/input without changing shared core/Healing/native adapters.

**Tech stack:** Existing TypeScript/React/Konva/Zustand/Vitest and Tauri frontend server. No dependencies.

Authority: docs/APPROVALS.md and approved/CAD-MODIFY-TRANSFORMS/B01-R2/{SPEC.md,FUNCTIONS.json,SOURCE_MAP.md}. Archived Autodesk base-angle/axis-erase/proportional factor workflows already researched; mathematical implementation is original. Frozen design labels are historical; registry and current explicit user instruction authorize runtime implementation.

## File map and contracts

Create under smart-cut-quote/src/components/mini-cad/: transformGeometry.ts, transformController.ts, TransformPanel.tsx and __tests__/transform{Geometry.test.ts,Runtime.test.tsx,Canvas.test.tsx}. Modify session.ts, MiniCadCanvas.tsx, CadEntityView.tsx, src/pages/MiniCad.tsx and MiniCad.css. Keep IO adapters/shared core unchanged.

`TransformTool = 'rotate'|'mirror'|'scale'`; `TransformRequest = {tool,base,axisEnd?,value?}`; `calculateTransform(entities,request)` returns `{entities,noOp}` or throws before any mutation. Formulae: rotate p about b with sin/cos of degrees modulo360; mirror p = b + (2uuᵀ−I)(p−b), normalized axis u; scale p = b+k(p−b). ARC reflection maps old end to new start and old start to new end; positive scale preserves angles/sweep. Native +Z/radian ARC remains analytical. Validate source and result, all vertices and closing segment, bounded coordinates/radii and no zero segments. Reject opaque/3D/bulged/width-bearing payloads rather than flattening.

## Tasks

- [x] 1. Baseline: `node debug_output/cad-mvp/transforms-runtime-20261121/setup.cjs`. Back up59prior sources, checkpoint/matrices and protected pins. Assert prior deployment source match and original fixture hashes.
- [x] 2. Geometry RED → GREEN: `node debug_output/cad-mvp/transforms-runtime-20261121/run-check.cjs geometry-red` then `geometry-green`. Tests assert ±90° about nonzero base, CW/CCW/major ARC, reflected endpoints/sweep, arbitrary/reversed axes, polyline order/closed flag, styles/source immutability, scale2/.5 and bounds/no-op/whole-set validation. Known example: LINE(12,20→14,20), base(10,20), Rotate90 gives(10,22→10,24). Mirror around x=10 maps x12→8. Scale2 gives x14→18.
- [x] 3. Runtime/UI RED → GREEN: `.../run-check.cjs runtime-red`, then `runtime-green`. Real-store tests cover RO/ROTATE/MI/MIRROR/SC/SCALE, selection before/after start, transient preview, atomic mixed-set rejection, parameter/selection/Map/layer invalidation, keep/new IDs, confirmed erase/Back/Esc, modal background blocking, active Undo cancellation, idle Redo identity, no-op/reject/cancel preserving branch and unsupported IO guards. Implement dedicated controller and session/panel integration. Keep Mirror source erased only by explicit dialog confirmation.
- [x] 4. Canvas RED → GREEN: `.../run-check.cjs canvas-red`, then `canvas-green`. Assert dashed yellow candidates, blue source selection, base/axis guides, no candidate mutation, canvas selection/point acquisition via existing snap and disabled background input in confirmation. Add read-only geometry recap; footer remains reachable in compact layout. Update CadEntityView with optional preview dash only; stored styles unchanged.
- [x] 5. Run `.../run-check.cjs full-final`, `typecheck-final`, `build-final`. Review changes inline against all five frozen contracts. Preserve all failures and source pins. Do not claim independent review. No full-contract promotion or native graph claim.
- [x] 6. Additive frontend deployment to existing1420server only after retained index/assets check. Observe clean disposable native target before reload. Verify multi-selection Rotate/base/no-op/invalid, Mirror keep and erase confirmation cancel/confirm, Scale numeric/radius, active Undo/Redo and committed history; retain inspected official screenshots/ordered ledger. Restore original clean fixture using Undo; no Export/Apply/SaveQuote/source writes.
- [x] 7. Write bounded report, append evidence only to F-ROTATE-ANGLE/F-MIRROR-AXIS/F-SCALE-UNIFORM/F-TRANSFORM-ELIGIBILITY/F-TRANSFORM-LIFECYCLE, preserve original30cases/46NOT_RUN/nativeSave gate. Prepend PROJECT_STATUS with exact historical suffix; verify protected pins, fixtures, deployed sources/HTTP and evidence.

## Decisions and limits

Apply ends the transform and returns idle; Rotate/Scale retain source IDs/selection. Mirror creates new IDs, preserving original selection where present; erase selection cannot retain removed IDs. Undo/Redo snapshots restore stored identity. Preview input accepts existing absolute/relative/polar point parser when base/axis acquisition is armed; angle/factor use strict finite numeric fields. Selection can change through real canvas/window/crossing and panel checkbox controls before preview; any change invalidates candidate.

Angle abs<=36000°, modulo360 within1e-10° no-op; scale1e-6..1e6, abs(k−1)<=1e-12 no-op; axis length>1e-7mm. Source/result points and centers/base/axis ±1e6mm; all segments/radii>1e-7mm, radii<=1e6mm. ARC endpoint/sweep validation prevents full-circle/zero arc confusion. All layers must be on/thawed/unlocked/local. Modal Back/Esc retains preview; command Cancel/tool switch clears transient. Native document+graph/DWG/production Save and exhaustive native assertions remain open. Existing ARC Export/Apply rejection remains intact.

Completed within the bounded local runtime/fixture scope. Report: [TRANSFORMS-RUNTIME-2026-11-21](results/mini-cad-mvp/TRANSFORMS-RUNTIME-2026-11-21.md). Full approved contracts and native graph/DWG/Save remain open.
