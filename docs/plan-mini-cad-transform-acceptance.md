# Mini CAD Move/Copy acceptance follow-up

2026-11-21. Continue the authorized runnable MVP inline in the existing working tree. No delegation, staging, commit, install, deletion or frozen-package/native-DWG changes.

Authority: APPROVALS.md, approved/CAD-MODIFY/B01/SPEC.md F-MOVE/F-COPY/F-MODIFY-LIFECYCLE and the existing MVP matrix. Approved SPEC wins if matrix wording conflicts.

- [x] Preserve baseline source/build/fixture/protected hashes and historical checkpoint bytes in debug_output/cad-mvp/transform-acceptance-20261121/.
- [x] Exercise actual native LINE+CIRCLE preselection, arbitrary Move base, whole-set preview/accept, zero/cancel and history.
- [x] Exercise two Copy placements relative to the same original base, cancellation and Undo/Redo. Compare highlight behavior with the approved contract; record any matrix-only requirement separately.
- [x] Investigate observed defects before editing. For a confirmed defect, add a meaningful regression, implement the smallest fix, run focused/full Mini CAD tests, TypeScript/build, then recheck actual UI.
- [x] Inspect saved evidence, review changes inline, update isolated matrix evidence and report; prepend PROJECT_STATUS.md while preserving all historical bytes. Close only fully evidenced cases; retain native DWG/production Save and unsupported branches as open.

Current frontend baseline: precision-input-20261121/frontend-dist (JS index-CeLtHtup.js). Current disposable native window: official inventory HWND131176. Existing source fixture has four entities and is immutable.

## Observed Copy feedback defect and bounded correction

Native placement at @0,100 then @0,-100 correctly creates 6 then 8 entities from the original base, but every new copy renders white. MVP-COPY-01 expects newly created copies highlighted. Source selection stays blue and must remain the source of subsequent placements (F-COPY/F-MODIFY-LIFECYCLE).

Root cause: the session publishes geometry but no result feedback; the canvas derives emphasis only from selectedIds. Replacing selectedIds with copies would break source ownership on the next placement. Highlighting all copies forever would add persistent presentation state to geometry/history. Selected approach: retain only the latest committed batch as transient session references; render that batch in the existing result/preview yellow, preserve actual layer/color/selection and the original base, and clear feedback on command cancel/tool switch. Match entity references so a different entity reusing an ID cannot inherit old feedback. Existing approved design and user authorization to complete MVP apply; no new geometry or layout design is introduced.

Regression scope: visible latest-batch feedback, repeated noncumulative placement, stable IDs/style/selection, preview-first/command/document Undo, exact Redo identities, stale-document feedback and cancel/tool-switch clearing.

## Results

Native Move/Copy/history action sequence and seven inspected saved PNGs are recorded in the evidence directory. Copy result feedback fixed with RED/GREEN regressions; final7focused/153full tests, TypeScript and frontend build pass. Inline review found no unresolved critical/important defect in this slice. Move/history02 close for the bounded fixture; Copy complete case retains a native UUID evidence gap. Matrix5PASS/25NOT_RUN; all46full contracts remain NOT_RUN. Report: [TRANSFORM-ACCEPTANCE-2026-11-21.md](results/mini-cad-mvp/TRANSFORM-ACCEPTANCE-2026-11-21.md).
