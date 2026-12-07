# Mini CAD — File/session cancellation and rejection acceptance

2026-11-21. Continue the user-authorized next task inline using the approved CAD-FILE-SESSION B02 contracts and runnable MVP plan. The APPROVALS registry is the authority; frozen SPEC wording remains historical. This task verifies existing behavior in the disposable four-entity DXF session. No new feature design is required.

- [x] Snapshot HEAD/index, approved packages, native binary, relevant source/test files, current frontend and complete checkpoint/matrix bytes.
- [x] Create deterministic malformed and truncated DXF fixtures independently of the product writer. Keep the valid source and all fixtures immutable after generation.
- [x] Reacquire official SmartCut target and inspect baseline. Create a known dirty edit plus an undone second edit, so both Undo and Redo can be checked after canceled/rejected Open.
- [x] Cancel the real native picker. Open malformed and truncated fixtures through the picker; inspect concrete rejection and absence of a replacement action. Dismiss each inventory and verify the current drawing remains usable.
- [x] Open a valid source while dirty, then keep the current drawing using button and Escape branches. Verify source path, geometry, dirty state, selection and known Undo/Redo results.
- [x] Run existing focused Open-flow/raw-DXF regressions for object/history reference preservation and parser rejection. If a product defect appears, investigate before a minimal regression-backed fix; otherwise retain production source and previous full-suite/build results as historical evidence.
- [x] Restore original fixture geometry with Undo. Inspect saved capture-only images, review evidence inline, update case-level matrix/report and prepend PROJECT_STATUS while retaining historical bytes exactly. Verify hashes, links, status consistency and whitespace.

Only fully evidenced bounded MVP cases may be promoted. All 46 full-contract statuses and native DWG/production Save gates stay unchanged. Stale asynchronous load injection and full dirty-close/Save behavior are separate cases and cannot be inferred from synchronous picker cancellation.

Use official cua_repl for all UI interaction. A guarded existing SmartCut-only GDI helper may save images, with no input. No Export, Apply, Save Quote, database write, source overwrite, agents, staging/commit, install, deletion, security/license change or frozen-package edit. Preserve the existing dirty workspace.

## Observed defect: inventory Escape reaches the canvas

Actual malformed inventory Escape dismissed the dialog but also cleared the selected LINE. Source, geometry and history remained unchanged. The approved File/session cancellation contract requires keeping the old session; selection is transient session state and must survive dismissal. This is a repair of that existing contract, not a new feature/design approval.

The dialog currently calls `preventDefault()` and `files.dismiss()` in its React key handler. Dismiss synchronously releases the file lock; the bubbling native event can then reach the workspace window handler, which treats Escape as idle canvas cancellation. Scope Escape to the dialog by stopping propagation there. A generic workspace key-handler refactor would affect other modals unnecessarily; changing file-lock timing would add lifecycle coupling. The local dialog handler is the selected repair.

- [x] Add parameterized mounted regressions in `smart-cut-quote/src/components/mini-cad/__tests__/dxfOpenFlow.test.tsx` for valid, odd-pair and missing-ENDSEC inventories. Start from dirty loaded geometry with both Undo/Redo. Focus the real Keep button; send Escape; assert the dialog closes and source/geometry/selection/history references, baseline, camera and dirty state remain unchanged. Observe selection assertion FAIL before implementation.
- [x] In `smart-cut-quote/src/components/mini-cad/CadFileDialogs.tsx`, add `event.stopPropagation()` only in the Escape branch. Keep Tab handling and all file IO unchanged. Re-run the three regressions and full Mini CAD suite, TypeScript and build sequentially.
- [x] Deploy the verified frontend additively to the existing task server, retaining old assets and backing up its index. Restore the disposable drawing to clean before reload; reopen the immutable fixture through the real picker and explicitly confirm inventory. Repeat dirty picker/invalid-file/valid-inventory Escape paths on the new bundle, and verify known Undo/Redo coordinates.

Product source changes are restricted to the observed modal defect and its regressions. Preserve snapshots of both changed files for inline review. No native/Rust/security/permission changes are needed.

## Result

Completed within bounded scope: native dirty pickerCancel,malformed/truncated framing rejection,valid Keep/Escape and known Redo/Undo on finalbundle. Fixed CAD-FILE-003 with one production-line addition;3 mounted regressions RED to GREEN;156tests/18files,TypeScript/build exit0. Final4entities/0selected/clean,Selectidle,271%,Undo disabled/Redo enabled. Source/fixtures immutable.

[Report](results/mini-cad-mvp/FILE-SESSION-2026-11-21.md); evidence debug_output/cad-mvp/file-session-20261121/. MVP-OPEN-02 PASS;7PASS/23NOT_RUN. All46fullcontracts unchanged; OPEN-03/native delayed response and fullClose/Save remain open. NativeDWG/productionSave BLOCKED.
