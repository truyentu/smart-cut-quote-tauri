# MiniCAD File/session async acceptance

Bounded acceptance: **47 PASS / 0 FAIL, 4 files** (21 new acceptance cases and 26 maintained cases). Native source-conflict, malformed retry, valid retry/Escape and retained history observed. Original matrix remains **20 PASS / 10 NOT_RUN**, all46 full contracts NOT_RUN; master incomplete. Controlled native race and native export-fault timing are not certified.

## Deterministic tests

Run from smart-cut-quote: `node node_modules/vitest/vitest.mjs run --config .acceptance/file-session-async-20261122.config.ts --reporter=verbose`.

Real useCadFiles/workspaceSession/DXF codec and MiniCad controls execute; picker/read/create APIs are mocked and the canvas is replaced in component tests. Deferred promises explicitly control callback order. These are model/component evidence, not native callback interleaving evidence.

| Cases | Assertions |
| --- | --- |
| Canceled picker resolve/reject | No read, pending/error publication or drawing mutation; retry acquires ownership. |
| Old read resolves/rejects while newer read waits | Old completion cannot release the newer lock, replace inventory or publish error. |
| A to B to A during picker/read/confirm | Same restored Map still invalidates the request via session context; no fake tab. |
| New geometry or same-Map layer revision during read | Refuse stale publication and retain the newer document/history/layers. |
| Current read rejection, non-string, confirm rejection and source conflict | Exact owning document, entity/history references, source, baseline and receipt retained; retry opens a separate clean source tab. |
| Dismiss during confirm; resolve/reject later | Newer inventory remains locked and unchanged. Hook calls dismiss directly; this does not establish native Escape timing. |
| Unmount/remount during read/confirm | Old completion cannot publish into the new operation or session. |
| Actual controls during pending read | New/edit/Undo/precision key paths and command submissions do not commit; Cancel Open retains source/history. Forced fireEvent change bypasses native inert and leaves only a draft; first Undo clears it, then Redo/Undo traverses the retained committed history. No claim of a real tab-switch attempt. |
| Export-copy-close picker error/write error/newer revision | Dirty tab stays open, baseline/source retained, no export receipt published. Newer-revision injection deliberately bypasses blocked controls; an older valid copy may remain on mocked disk. |

Tests additionally check entity/selection/history/camera/settings/layer/source/baseline/receipt identity and absence of source writes where applicable. Maintained suites: dxfOpenFlow, workspaceTabs, dxfFileSession.

## Native observations

Official Sky, existing HWND329284 only; other sessions4195862/525134 untouched. Starting source four-types.dxf is immutable AC1021/mm,4entities/2layers/currentCUT/504%, clean with seeded color Redo. No native save/export.

| Observations | Result |
| --- | --- |
| 1-14 | Recovered maximized target and opened disposable confirmation-conflict.dxf. Initial forward-slash path was rejected by the Windows picker; backslash path succeeds. This OS path-format warning is a harness issue, not a product read error. |
| 15-16 | Inventory shows4entities and confirmation. Append exactly one LF to the disposable fixture only; confirm rereads source and refuses with “File nguồn đã thay đổi trên đĩa.” Original clean tab,4entities/0selected, disabled Undo and retained Redo remain; no new tab. |
| 17-19 | Retry same changed fixture: strict parser rejects framing (missing group-code/value pair), exposes Keep only, no Open button. Keep returns to original clean source. Appending LF was intended only to alter hash; the retry demonstrates malformed rejection, not valid changed-file parsing. |
| 20-22 | Retry unchanged before-copy: inventory again shows4entities and Open available. Escape dismisses; original clean tab/history retained. |
| 23-25 | Seeded Redo changes original LINE color to#0000ff,4dirty/1selected; screenshot Properties retains start10,20/end50,20,layer0,ByLayer style/weight. Undo restores#a4e7c2/clean/Redo. Escape ends4clean/0selected/CUT/Select/emptycommand/504%, no inventory. Geometry coordinates are visual evidence, not exact native UUID proof. |

**25 observations / 20 returned inputs / 0 input errors**. Every input has an immediate after-observation and references its preceding screenshot or AX observation. Initial capture/AX timing and intermediate OS warning are retained. Images, AX, action ledger and fixture before/after hashes are under debug_output/cad-mvp/file-session-async-20261122/.

## Verification and changes

Fresh preservation audit checks373existing frontend pins,370prior evidence pins,46served files/live HTTP, original DXF SHA7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e, plus historical29native/551protected pins, nativeR42clean, HEAD/index/tools/resources/packages. Historical verifier executes in memory with outputs redirected into this slice; pinned proof stays intact. Status retains its old suffix; master/gates/checklist retain old prefixes; both matrices stay byte-identical.

Only isolated .acceptance test/config, this slice's evidence and checkpoint documents added/updated. No product source/config/build/deployment/native/shared-core/vendor/license/security changes. Full515MiniCAD tests/typecheck/build remain source-identical historical results; the fresh47-test run is the scope claimed here. No agents/staging/commit/install/download/deletion/cleanup. Inline review checked tests against actual hook/controller guards and distinguished external revision injection from UI behavior; no product defect demonstrated in exercised branches.

Harness diagnostics retained: initial mergeConfig concatenated default include, so the unintended full run was stopped by verified runner identity without a completion claim; focused first run46PASS/1FAIL traced to fireEvent bypassing inert, then corrected47PASS. Initial audit test-count check failed on PowerShell UTF-16 output; verifier now decodes BOM correctly. These are test/verifier corrections, not product fixes.

## Remaining acceptance

MVP-OPEN-03 still needs controlled native delayed-picker/read/confirm completion after Cancel, A-B-A/revision change and remount. Native injected export failures/newer-revision close are also unobserved. Mock evidence cannot promote those criteria. Existing held-input/hover/mid-dragCancel/viewport pan/DPI branches remain open.

Next local task: audit and exercise remaining observable Curves/Transforms/Layers native branches, retaining explicit gaps for unavailable input/fault injection. NativeDWG corpus/privatecontext/regeneration/admission/loadedgraph/Save, actualDB/license service, production/signing/engines/install/cleanmachine gates remain open. User has no externalCAD; local Rust exists.
