# Draw Curves Runtime Implementation Plan

> Execute inline with executing-plans; user prohibits delegation. Continue the existing dirty workspace with byte backups rather than a separate checkout. No staging/commit, native rebuild, dependency install or source DXF write.

**Goal:** Implement approved CAD-DRAW-CURVES B01 Arc 3P and Circle 2P/3P in the local Mini CAD runtime.

**Architecture:** A pure analytical geometry module validates bounded WCS XY/mm points and returns native CCW ARC or CIRCLE geometry. The existing session owns accepted points, contextual typed candidates, layer defaults and one immutable history transaction per curve. A compact left form shares the command input; exact canvas paths, analytical picking and snaps preserve ARC geometry.

**Tech stack:** TypeScript, React, Konva, Zustand, Vitest; existing Tauri executable and HTTP frontend server.

Authority: `approved/CAD-DRAW-CURVES/B01/SPEC.md`, registry `APPROVALS.md`. Five contracts: F-ARC-3P, F-CIRCLE-2P, F-CIRCLE-3P, F-CURVE-INPUT, F-CURVE-LIFECYCLE. ARC uses radians, native CCW start/end; command metadata retains ordered input and signed sweep. No GPL code port. Source/center within ±1e6; 1e-7 < R <=1e6; all pairs >1e-7; altitude >max(1e-7,1e-9*longest).

## File map

- Create `smart-cut-quote/src/components/mini-cad/curveGeometry.ts`: validation, circle construction, signed/native arc mapping and arc queries.
- Create `CurvePanel.tsx` beside it: point step/input/preview/accept/Back/Cancel.
- Modify `session.ts`: aliases A/ARC/C2P/C3P, accepted buffer, candidate validation, Back, full transient Escape/Undo, atomic creation and command metadata.
- Modify `MiniCadCanvas.tsx`, `CadEntityView.tsx`, `pointerSelection.ts`, `pointSnap.ts`: analytical preview/render/pick/region/snap with existing layer appearance.
- Modify `src/pages/MiniCad.tsx` and `MiniCad.css`: enable Arc, Circle methods, left form and read-only arc inspector.
- Create `__tests__/curveGeometry.test.ts`, `curvesRuntime.test.tsx`, `curvesCanvas.test.tsx`.
- Retain evidence in `debug_output/cad-mvp/draw-curves-20261121`; update report, matrix and checkpoint only after verification.

## Tasks

- [x] 1. Back up 54 baseline sources, protected pins, fixtures, checkpoint/matrix and served index. Record HEAD/index without modifying Git state.
- [x] 2. Geometry RED: `node debug_output/cad-mvp/draw-curves-20261121/run-check.cjs geometry-red`. Cover known centers/radii, all 3P permutations, CW/CCW/270° mapping, duplicate/collinear/near-collinear, tiny/large and translated cases. Implement pure translated circumcenter and native angle mapping; rerun `geometry-green` expecting all PASS.
- [x] 3. Session/UI RED: `.../run-check.cjs runtime-red`. Real store/UI assertions for aliases, per-step validation, relative/polar last accepted base, stale revision, input replacement, Back candidate then point, Esc/tool switch/Undo full cancel, idle Redo, stable IDs/new branch and layer defaults. Implement session and panel; run `runtime-green`, retain every failed run.
- [x] 4. Canvas RED: `.../run-check.cjs canvas-red`. Verify analytical ARC preview and layer styling, invalid candidate disappearance, correct major/minor picking/window/crossing and endpoint/midpoint/center snap. Implement exact canvas arc path and bounded analytical queries; run `canvas-green`.
- [x] 5. Run `.../run-check.cjs full-final`, `typecheck-final`, `build-final`; expect all tests PASS and exit0. Review source diff inline for frozen boundaries, history/dirty correctness, unsupported Modify writes and persistence refusal before IO. No independent reviewer claimed.
- [x] 6. Additively deploy built frontend to existing1420 server after checking old index hash and retaining every asset. Observe clean native target before reload. Verify bounded Circle2P/3P, Arc CW/CCW/major, invalid/Back/Cancel/history in native app; save inspected guarded captures. Do not Export/Apply/SaveQuote.
- [x] 7. Write bounded report, append evidence only to five function records (full acceptance stays NOT_RUN), retain original30cases and native DWG/Save gates. Prepend PROJECT_STATUS using Buffer.concat with exact historical suffix. Verify protected/source/fixture hashes, HTTP bundle and evidence chronology.

## Review boundaries

Existing `writeDxfCopy` and part validation reject ARC before file IO; do not expand serialization scope. CIRCLE persistence retains existing constraints. ARC General Properties/Modify remain unsupported writes; inspection/selection/snap are supported. Native document graph, DWG, production Save and complete contract acceptance remain gated. Finish this milestone before starting Transforms or advanced Layers.

## Acceptance checkpoint

Completed within the bounded fixture scope documented in results/mini-cad-mvp/DRAW-CURVES-RUNTIME-2026-11-21.md. Full native contracts remain NOT_RUN; DWG/production Save BLOCKED. Fresh resume319tests/typecheck/build match deployed source. Final original6clean; Rotate/Mirror/uniform Scale is next and not started.
