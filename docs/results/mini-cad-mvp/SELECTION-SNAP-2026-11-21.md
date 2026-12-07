# Mini CAD selection and object snaps

2026-11-21. **Implementation and automated checks PASS; native mouse acceptance BLOCKED.** Overall release remains M2_DXF_SUBSET_PARTIAL.

Implements the bounded part of approved CAD-SELECTION-SNAP-UNDO-B01 for admitted LINE/CIRCLE/straight POLYLINE. Existing shell and legacy Healing remain separate. [Plan](../../plan-mini-cad-selection-snap.md).

## Behavior

- Click adds the nearest stroke within 6 CSS pixels; Shift removes only. Empty click clears. Hidden objects are excluded; visible locked objects remain inspectable. Existing edit eligibility still rejects locked geometry.
- Left-to-right window contains whole objects. Right-to-left crossing uses analytical segment clipping and circle circumference intersection instead of bounding boxes. Closed Polyline includes its closing edge; empty interiors are excluded.
- Region belongs to the session: Escape cancels the region first, then clears idle selection on the next press. Late mouseup cannot commit a canceled region. Undo cancels a region before geometry history; tool switch and mouse leave also clear it.
- Point prompts use the same snap function for preview and click. Endpoint/Midpoint default on, Center default off. All Polyline vertices and edge midpoints are included, including the closing edge. Acquisition radius is 8 CSS pixels across zoom levels. Grid visibility is independent.
- Object snap settings have draft Apply/Cancel/Escape, keyboard focus containment/restoration, and an empty-set notice. The one-point override works even with OSNAP off. Accepted point or cancel consumes it; invalid input retains it. Explicit typed coordinates bypass snap. Local LINE/PLINE Undo clears the override.
- Selection and snap preferences remain UI/session state, with no geometry transaction or dirty marker changes. Settings persist within the retained workspace, including across New/Open, until changed; tests explicitly reset their preference fixture.

## Verification

Evidence: `debug_output/cad-mvp/selection-snap-20261121/`.

| Check | Fresh result |
| --- | --- |
| Initial event-path regressions | All 12 failed against original code; then all 12 passed |
| Lifecycle regressions | RED reproduced local Undo retaining override and invalid Rectangle point consuming it; GREEN after fixes |
| Final focused selection/snap | 18/18 PASS (`focused-green.json`) |
| All Mini CAD regressions | 129/129 PASS across 16 test files (`regressions.json`) |
| TypeScript | `node node_modules/typescript/bin/tsc --noEmit`, exit 0 |
| Frontend production build | Vite build, exit 0; existing chunk/import warnings |

Actual runner is installed Node v26.13.1, Vitest 4.1.1 with `--configLoader native --maxWorkers=1 --testTimeout=15000`. Node emits a localStorage experimental warning; no test failed. Initial wrong parent-directory Vitest path was corrected to frontend-local node_modules; no dependency install.

Build saved additively under evidence `build/`: JS `index-D_694KbB.js`, CSS `index-Dh4Q8yu1.css`. No running app reload, server asset replacement or native rebuild in this implementation continuation. The current desktop window still runs the earlier bundle. The React/Konva harness replaces native rendering only; it exercises production stage event handlers, session and store. It does not prove actual desktop mouse/hover/marker rendering.

Inline review checked the analytical predicates, nearest hit behavior, history references, override lifecycle, settings focus handling and legacy isolation. The first extra lifecycle run also exposed test preference leakage from a preceding settings Apply; resetting test preferences fixed that test fixture without changing the intentional workspace persistence behavior. No delegated review, agents, staging, commit, install, deletion, quote/database mutation or native DWG work.

## Desktop boundary and next action

The earlier attempt in this same task observed clean 869d source/2 entities through accessibility, but clicking Select via official Computer Use failed with `coordinate input geometry is unavailable`; recorded in `desktop-blocker.json`. The bounded recovery budget is retained, with no transport/security changes or uncertain input replay. No further native click/drag success is claimed. GDI capture alone cannot verify mouse actions.

Remaining acceptance: load this frontend bundle in a disposable app session once official pointer geometry is available, then inspect actual click/add/Shift-remove/window/crossing, snap hover/click at two zoom levels, and Escape/Undo during drag against a generated fixture. Preserve the existing user's app drawing. Full two-phase input, Ortho/Polar/Grid Snap, ARC/curves, broader resources and general topology remain outside this slice. Original 30 MVP cases/46 full workflow contracts are not promoted. **Native loaded DWG transaction/production Save remains BLOCKED.**
