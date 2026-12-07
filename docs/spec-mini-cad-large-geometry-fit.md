# Mini CAD: fit large valid geometry

Scope: focused correction under the approved completion plan's observed-defect workflow. Native RED evidence: `debug_output/cad-mvp/curve-direction-limits-20261122/042-maximum-circle-zoom-fit-0.jpg`, observation42 in its ledger. This is not a new drawing tool or a change to source-file/Save policy.

## Root cause

`MiniCad.tsx:78` delegates Fit to the protected shared store. In `packages/core/src/lib/dxf-editor/store.ts:288`, shared `zoomToFit` computes `zoom=min((cw-100)/spanX,(ch-100)/spanY,10)` and centers using this zoom, but stores `zoom:max(0.1,zoom)`. A radius1000000 circle needs approximately0.000191px/mm in the observed canvas. Its camera position is computed with0.000191 but rendered with0.1. The viewport therefore neither centers nor fits the circle. `setCamera` itself does not clamp.

MiniCadCanvas's wheel handler independently clamps to0.1. Fixing Fit alone would allow the next wheel event to jump back to the broken scale. The footer rounds zoom percent to an integer and would show0% after a correct fit.

The geometry transform is WCS Y-up: screenX=(worldX-camera.x)*zoom; screenY=canvasHeight-(worldY-camera.y)*zoom. No geometry mutation is needed.

## Design and alternatives

Use a MiniCAD-owned camera helper and wire only this workspace's Fit/wheel/zoom label. Retain the existing50px padding for normal viewports,10x Fit cap,50x wheel cap, all committed entity inclusion and conservative full-circle ARC bounds. Use positive finite zoom down to1e-8, consistent in both offsets and scale; reduce padding for tiny positive viewports. Empty Fit retains the established default-camera behavior; invalid measurements do not write a camera.

Changing the shared store would affect Healing and other consumers and violate the retained core scope. A special override only for million-mm circles would miss large LINE/ARC/Polyline drawings and leave the wheel jump unresolved. The local camera helper addresses the observed cause without either expansion.

New helper: `smart-cut-quote/src/components/mini-cad/viewportCamera.ts`. Modify `MiniCad.tsx` and `MiniCadCanvas.tsx`; regressions use existing workspace and actual canvas handlers. Shared core, frozen specs, native code, license/security, source DXFs, geometry/style/history and older EXEs/packages remain unchanged. This design implements the already authorized defect correction; no repeated approval or delegation.

## Acceptance

- Toolbar Fit places all four extrema of a validR1000000 circle within the measured viewport padding, centers it with positive finite camera values and preserves entity/selection/history/layer references.
- A wheel event at the fitted scale remains below0.1 and preserves the WCS point under the pointer; no geometry/history changes.
- Footer reports a positive fractional zoom percent instead of0%.
- Ordinary-sized drawings and clean-empty Fit retain expected behavior; invalid dimensions do not corrupt the camera.
- Focused tests fail on the current code for the observed reason, pass after the correction; full MiniCAD/typecheck/plain build pass. Native green must show the large circle fitted and usable, then Undo/Redo and clean-source return. Automated-only success is not native acceptance.
- Preserve prior served assets and sessions. Any additive frontend publication/new index is a separately recorded, explicit exception to previous deployment pins; retain before-index bytes and verify HTTP payload hashes. Do not run an older audit unmodified after intentional source/deployment changes or rewrite its pinned result.

No matrix promotion for DPI/compact/pan/held-input or the full View contract from this bounded correction. NativeDWG/Save/license/DB/production/install gates remain incomplete.
