# smart-cut-quote-tauri — visual reference and UI review

## Entry points

- Approval authority: [active registry](APPROVALS.md).
- Selected main UI: [approved viewer](approved-view/CAD-WORKSPACE.html), [scope and frozen package](approved/CAD-WORKSPACE/B01-MAIN-R2/SPEC.md).
- Current work: [project status](PROJECT_STATUS.md).
- Current technical plan: [runnable Mini CAD MVP](plan-mini-cad-runnable-mvp.md), [acceptance matrix](mini-cad-mvp-acceptance-matrix.md), [machine-readable cases](mini-cad-mvp-acceptance-matrix.json). User direction 2026-11-17: first obtain a real visible editor, then test/fix through Computer Use with validated GDI capture fallback if necessary. [M0 checkpoint](results/mini-cad-mvp/M0-2026-11-17.md): startup config/tests/frontend build PASS; direct UI BLOCKED on Computer Use app access, native rebuild BLOCKED on disk space. MVP-RUN-01 BLOCKED; other 29 live cases NOT_RUN. Reuse the existing editor, bounded DXF copy export/reopen first; retain full approved-workflow coverage separately.
- Retained native track: [P0 native DWG I/O + document transaction](plan-mini-cad-p0-native-dwg.md), [technical design](spec-mini-cad-p0-native-dwg.md), [source/API findings](research-mini-cad-p0-native-dwg.md). Isolated R42 d694e51ff33e9fc8f19c6af00bd8b2ad194908ec in .worktrees/cad-p0; native loaded transaction/production Save BLOCKED. Native proof/corpus/regeneration/transaction/safe-save/bridge gates remain required for M4 and the final DWG target. DXF-copy MVP does not satisfy native Save.
- Screens awaiting review: [pending index](drafts/INDEX.html).
- Source catalogue: [reference index](ui-reference/INDEX.md).
- Selected Layers/Properties Advanced: [approved viewer](approved-view/CAD-LAYERS-ADVANCED.html), [frozen scope](approved/CAD-LAYERS-ADVANCED/B01/SPEC.md), [review plan](plan-mini-cad-layers-advanced-review.md), [QA](drafts/mini-cad-layers-advanced/PACKAGE_QA.md). Fifteen layouts/five contracts APPROVED: Isolate/Restore view, Match field mask, single-object geometry. Basic and three advanced design scopes now selected. User separately approved P0 harness execution; design approval remains distinct from runtime acceptance. [Backlog](mini-cad-review-backlog.md).
- Selected Modify Transform: [approved viewer R2](approved-view/CAD-MODIFY-TRANSFORMS-R2.html), [frozen scope](approved/CAD-MODIFY-TRANSFORMS/B01-R2/SPEC.md). Twelve layouts/five contracts APPROVED. R2 repairs approval metadata encoding only; reviewed UI/spec/contracts unchanged. Earlier B01 retained. Native runtime/DWG gates remain open.
- Selected Draw Curves: [approved viewer](approved-view/CAD-DRAW-CURVES.html), [frozen scope](approved/CAD-DRAW-CURVES/B01/SPEC.md). Nine layouts/five contracts APPROVED: Arc 3P and Circle 2P/3P. Native/runtime/DWG verification remains open.
- Selected File/session: [approved viewer](approved-view/CAD-FILE-SESSION.html), [frozen scope](approved/CAD-FILE-SESSION/B02/SPEC.md). UI/design functions APPROVED; runtime implementation remains unverified.
- Selected Selection/Snap/Undo: [approved viewer](approved-view/CAD-SELECTION-SNAP-UNDO.html), [frozen scope](approved/CAD-SELECTION-SNAP-UNDO/B01/SPEC.md). Twelve layouts and six design contracts APPROVED; runtime/native/DWG verification remains open.
- Selected Draw: [approved viewer](approved-view/CAD-DRAW.html), [frozen scope](approved/CAD-DRAW/B01/SPEC.md). Twelve layouts and six design contracts APPROVED; extended Draw tools deferred, native/runtime/DWG verification open.
- Selected Modify: [approved viewer](approved-view/CAD-MODIFY.html), [frozen scope](approved/CAD-MODIFY/B01/SPEC.md). Fourteen layouts/six bounded design contracts APPROVED; advanced tools/curves/polyline offset deferred, native runtime/DWG verification open.
- Selected Layers/Properties: [approved viewer](approved-view/CAD-LAYERS-PROPERTIES.html), [frozen scope](approved/CAD-LAYERS-PROPERTIES/B01/SPEC.md). Fifteen layouts/seven design contracts APPROVED. ByBlock preserve-only; block/xref/advanced property semantics deferred. [Package QA before approval](drafts/mini-cad-layers-properties/PACKAGE_QA.md), [approval QA](approved-view/QA.md). All five bounded workflow designs now selected; native DWG/document P0 and remaining runtime acceptance gates are still open.

The approval registry selects the active design. A new draft remains pending even when an earlier baseline is still approved.

## Working agreement

1. Read the registry first to select each active approved scope; then read current status and relevant decisions.
2. Inspect actual source images together with the manual text. Keep source identity, physical page, printed label and image path traceable.
3. Work in the current draft. Include UI, important function/data contracts, relevant confirm/cancel/error states and explicit proposed adaptations.
4. When tools allow it, render the HTML, inspect native screenshots and verify the relevant interactions before presenting it.
5. The user approves a concrete scope. Freeze its evidence/specification/hashes in a new approved package, update the registry and refresh the pending list. Keep old baselines unchanged.
6. Implementation uses selected approved packages. Carry unresolved dependencies and test status forward explicitly.

## Meaning of approval

Layout, function behavior, data meaning, product acceptance, calculation validation and hardware authorization are separate. Parent/menu approval does not approve its destination screens. Existing recorded approvals remain effective for their stated scope.

Do not select the newest filename as the baseline. An approved working companion may remain under drafts; only the registry determines the active package and pending scope.

## Handoff

Give the implementation agent the project entry, registry, selected package paths and integrity results, current status, open decisions and acceptance scenarios. Preserve the distinction between source evidence, target rules, demo fixtures and verified implementation.
