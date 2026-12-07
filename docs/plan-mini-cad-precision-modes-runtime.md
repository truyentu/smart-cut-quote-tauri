# Mini CAD precision modes runtime

Authorized slice of [master completion plan](plan-mini-cad-completion.md), phase3. Existing approved `CAD-SELECTION-SNAP-UNDO/B01` SPEC and draft define mutually exclusive Ortho/Polar, independent Grid display/Grid Snap, explicit typed coordinates first, object snaps before directional fallback, and a bounded **Polar90°** demo. No new CAD algorithm/library or shared-core change is needed. User's sequential implementation request covers this existing scope; no repeat approval or agents.

Design: retain precision in the per-tab controller as `{direction: none|ortho|polar, gridSnap: boolean}`. Initial modes remain off to preserve existing runtime behavior. Ortho and bounded Polar90° project the pointer onto the nearest WCS X/Y axis through the last accepted point (Mirror axis uses its accepted base). No base means no directional adjustment. Grid Snap uses the existing fixed world `gridSize` (10 mm default), independently of adaptive display spacing. Acquire real object snap first; an explicit one-shot override without a matching candidate must not fall back to free/grid/directional input. Typed coordinates bypass all pointer modes. Draw/point preview, cursor and committed point share the same acquisition function.

Keep current toolbar; add status toggles and F3/F7/F8/F9/F10 mappings from the approved draft. Status actions wrap at compact widths. Mode changes are view/precision state only: no document/history/dirty/Redo changes; retain per-tab modes, cancel only per-prompt override. Do not claim configurable polar angles/UCS/OTRACK.

- [x] RED model/runtime/canvas tests for exclusivity, exact pointer projection/grid, object priority, override-without-hit, finite limits, typed priority, history/Redo, tab ownership and guarded shortcuts.
- [x] Implement local `pointerPoint`/precision controller state; wire pointer ghost/cursor/accept consistently. Keep raw selection/Modify target picking unchanged.
- [x] Wire status toggles/keyboard and compact wrapping; verify dialog/focus guards.
- [x] Focused/full Mini CAD tests, TypeScript/plain build and inline review; preserve old source/protected/native artifacts.
- [x] Additive local deploy; native Ortho/Polar/Grid Snap and typed/Undo/Redo/Cancel checks; update matrix only to demonstrated scope.

Evidence: `debug_output/cad-mvp/precision-modes-20261122/`. No staging, commits, cleanup, native/security/vendor/license/shared-core edits.

Checkpoint: [report](results/mini-cad-mvp/PRECISION-MODES-2026-11-22.md). 15 new tests; 495/495 in41files, typecheck/plain buildexit0 with347samepins. Native73observations,48emitted/46retainedimagefiles; actual Ortho/Polar/GridSnap/typedpriority/Redo/ApplyCancel/override refusal+accept+cancel/per-tab defaults/dirty-close Discard observed. Stationary-pointer coordinate defect fixed with RED/GREEN. MVP-SNAP-02 bounded PASS;12PASS/18NOT_RUN,46fullcontractsNOT_RUN. Master task continues with selected DXF destination.
