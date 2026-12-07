# Mini CAD Selection/Snap implementation plan

2026-11-21. Continue the user-requested selection/window/crossing/snap task inline. Design authority: approved CAD-SELECTION-SNAP-UNDO-B01 F-SELECT/F-SNAP/F-CANCEL; APPROVALS registry takes precedence over historical PROPOSED wording in frozen SPEC. Preserve approved shell and files; no new approval cycle for implementing that contract. Use writing-plans, systematic-debugging, industrial-debugging and TDD. No agents, staging, commits, installs, deletion, native DWG changes or database Save Quote. Current authorized runnable tree retains existing dirty work.

**Goal:** correct selection and bounded object snaps for admitted LINE/CIRCLE/straight POLYLINE, without changing the legacy Healing editor.

**Architecture:** Mini CAD-only analytical selection/snap helpers; session owns transient selection box and snap state so Escape/Undo/tool changes share one lifecycle. Canvas uses the same helper for preview and click acquisition. Existing store retains geometry/history. Settings stay UI/session state. Do not edit shared core behavior.

- [x] Read status, approved spec, registry, canvas/session/shared renderer and snap helpers. Baseline under debug_output/cad-mvp/selection-snap-20261121.
- [x] Try supported native pointer once: official cua.getApp/app.click Select returned `coordinate input geometry is unavailable`. Stop uncertain input; retain desktop acceptance BLOCKED, do not bypass or reset recovery budget.
- [x] RED real session/canvas tests: additive pick, Shift removal, empty clear, exact crossing vs bounding-box false positives, window containment, closed polyline closing edge, hidden exclusion/locked inspection, Escape/Undo region cancellation and clean history.
- [x] Implement pointerSelection.ts with finite screen-space pick6px, exact segment/rectangle and circumference/rectangle predicates; wire session and MiniCadCanvas. No ARC admission expansion.
- [x] RED snaps: all polyline vertices/segment midpoints including closing edge,8CSSpx at different zoom, hidden exclusion/locked eligibility, prompt gating, running Endpoint/Midpoint default, Center override, consume on accept/cancel and typed coordinate precedence.
- [x] Implement pointSnap.ts and session snap lifecycle. Add bounded Snap settings Apply/Cancel and one-point override controls in existing status/command area, with focused accessible dialogs. Grid display remains independent; no Ortho/Polar/two-phase input scope expansion.
- [x] Run focused RED/GREEN, all Mini CAD regressions, TypeScript and frontend build to new evidence folder. Review diffs for history/identity/legacy isolation and source preservation.
- [x] Record report/matrix/checkpoint. Separate automated event-path evidence from unavailable desktop drag/hover evidence. Preserve original30MVP cases/46contracts and native loaded DWG transaction/production Save BLOCKED. Retain historical status bytes as suffix.

Tests used installed Node v26.13.1 and vitest --configLoader native --maxWorkers=1 --testTimeout=15000. Canvas harness mocks only react-konva native rendering; exercises production event handlers/session/store with analytical fixtures. It cannot certify actual mouse/hover/ghost display. No native executable rebuild required for frontend logic. Keep current app drafts; do not reload an owned drawing just to claim a test.

## Result

Implementation/automated checks completed: 18 focused and 129 full Mini CAD regressions passed; TypeScript and frontend production build exit 0. [Report](results/mini-cad-mvp/SELECTION-SNAP-2026-11-21.md). Desktop mouse acceptance stays BLOCKED; build saved in evidence/build and not loaded into the existing app. Next live acceptance is pending official pointer geometry recovery.


## Live session follow-up ? 2026-11-21

- [x] Deploy verified bundle additively to existing task server; retain old assets/index backup and existing windows.
- [x] Open new disposable native session and generated 4-entity fixture through actual native picker/inventory.
- [x] Observe keyboard Object Snap defaults, Escape cancellation, Apply persistence, restore defaults and clean document/history.
- [ ] Actual native click/window/crossing drag/hover/snap acquisition: BLOCKED by `coordinate input geometry is unavailable`; native capture timed out. No pointer replay/custom input bypass.

[Live report](results/mini-cad-mvp/SELECTION-SNAP-LIVE-2026-11-21.md). Evidence: `debug_output/cad-mvp/selection-live-20261121/`. Earlier result above describes the implementation checkpoint before deployment; only the new session now runs the bundle. Previous test/build results are historical; no product changes or rerun in this follow-up.

## Current native follow-up — 2026-11-21

The preceding BLOCKED observation is historical. In new disposable PID12076/HWND131176, official native capture/click/drag now works; recovery cause unknown. Actual additive pick/clear/window/crossing, bounding-box false-positive exclusion, circle circumference, closed Polyline edge and exact Endpoint/Midpoint/Center acquisition were observed. [Current report](results/mini-cad-mvp/PRECISION-INPUT-2026-11-21.md). Shift removal, hover-only, zoom-radius sweep, hidden/locked and cancellation during atomic drag remain unverified; the combined unchecked acceptance item above stays open. Typed preview/accept was implemented separately; see [precision-input plan](plan-mini-cad-precision-input.md).

## Radius and Redo follow-up — 2026-11-21

[Current report](results/mini-cad-mvp/SELECTION-RADIUS-2026-11-21.md): actual LINE Endpoint/Midpoint and Circle Center acquisition insideabout5px/outsideabout13px at244% and178%, confirmed in Properties. Repeat window/crossing at178% and typed LINE-to-Circle switch/Circle preview Escape observed. Known Move Redo survives selection/sidebar/zoom/snap settings/NaN/zero/cancel; HISTORY-03 PASS,6PASS/24NOT_RUN. No source change or fresh test/build; prior153tests/build remain historical.

The earlier zoom-radius gap is closed for this fixture. Remaining unchecked combined native acceptance requires Shift-remove, hover-only eligibility/marker, hidden/locked, transient blue/green region and mid-drag Escape/Undo. Official API cannot currently express held-click/mid-drag interruption; current writable DXF admission has no hidden/locked fixture. Do not promote complete SELECT/SNAP/CANCEL cases or46fullcontracts. NativeDWG/productionSave remains BLOCKED.
