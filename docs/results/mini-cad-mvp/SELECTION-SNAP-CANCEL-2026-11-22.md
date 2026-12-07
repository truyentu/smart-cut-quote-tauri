# MiniCAD Selection/Snap/Cancel acceptance

Bounded native acceptance only. Original totals **20 PASS / 10 NOT_RUN** and all46 full contracts NOT_RUN remain unchanged. SELECT-01/02, SNAP-01 and CANCEL-01 are not promoted; master remains incomplete.

## Observed results

Existing returned HWND329284, immutable four-types.dxf AC1021/mm,4entities/2layers/currentCUT,504%. Other sessions4195862/525134 received no input. Original LINE10,20 to50,20/layer0/#a4e7c2/ByLayer. Seeded Redo is the existing supported LINE color transaction from the preceding viewport checkpoint.

| Branch | Native evidence and result |
| --- | --- |
| Window versus crossing | Observations4–5: LTR70,1000 to520,1180 selects only the contained LINE; reverse drag over the same rectangle highlights LINE plus partially intersected CIRCLE,2selected. ARC/rectangle remain unselected visually. LINE geometry inspected; exact selected UUID set was not exposed. |
| Empty click and idle Escape | Empty canvas350,1200 clears selection at6. Click190,1152 selects LINE at30. Final idle Escape clears selection at39. No geometry or dirty-state change. Ordinary multi-click toggle permutations were not certified. |
| Endpoint override refusal/acquisition | At11, empty canvas is refused with “endpoint · chưa có candidate trong 8 px”; LINE first-point prompt and Endpoint override remain. Near-endpoint click94,1155 at12 accepts exactly10,20, displays marker/tooltip and advances to next-point prompt. Override resets to Next point. No segment committed. |
| Active Undo | Ctrl+Z at13 discards the transient accepted LINE base/tool, returns Select, and restores the seeded Redo without undoing source geometry. |
| Snap settings cancellation | At14–17 Endpoint/Midpoint checked, Center unchecked. Stage Center checked, Escape, reopen: Center remains unchecked; originals retained. Cancel closes the dialog at18. Checkbox state is screenshot evidence; AX labels alone do not expose checked state. |
| Unknown command | BOGUS at19–20 clears input and leaves4clean/Select/Redo. Feedback is generic coordinate/command guidance, not a specific “unknown command” message; no claim of explicit diagnostic acceptance. |
| Invalid coordinate and recovery |1000001,0 at22–23 is refused with invalid-coordinate feedback, clears input and commits no point/geometry. Valid25,45 then works; relative@20,0 previews45,45. |
| Tool switch | LINE preview at26 is cleared by choosing Circle at27: no ghost/base/input remains, Circle asks for center. Escape at28 returns Select;4clean/Redo retained. |
| Move preview and layered Escape | At31–36, base20,20 then@10,0 previews destination30,20 with translated yellow ghost. Properties stays at original10,20 to50,20. First Escape clears candidate/input/ghost while retaining destination prompt. Second Escape returns Select and restores Redo. No Move committed. |
| Final history preservation | Redo37 restores only original LINE color#0000ff,4dirty/1selected; geometry/layer/linetype/lineweight unchanged. Undo38 restores#a4e7c2/clean/Redo. Escape39 leaves4clean/0selected/CUT/Select/emptycommand/Advancedclosed,settings retained. No save/export/source write. |

## Coverage limits

Shift-remove requires held-key plus pointer input; supported Sky DragInput has no modifier or held-button parameter. Atomic drag only exposes its completed result, so blue/green live selection overlays and Escape during an active drag remain unaccepted. Hover-only marker acquisition and exact8px boundary were not tested; the unmatched tooltip reports8px but does not establish a measured boundary. This slice covers Endpoint at504%; historical Midpoint/Center/two-zoom evidence retains its original scope.

Full SELECT-01 still needs Shift-remove and complete eligibility permutations; SELECT-02 needs live overlay, exact selected IDs and geometry/scale invariants. SNAP-01 still needs eligible hover/hidden exclusions and complete radius/zoom assertions. CANCEL-01 still needs a region begun then canceled mid-drag. Historical locked/hidden/frozen cases do not fill these missing assertions automatically.

Initial capture was occluded. Official activation returned357×932 with stale AX; screenshot-backed titlebar double-click maximized the target. Subsequent screenshot-1 coordinates and fresh editable-field indexes were used. Final main capture1080×1880 plus auxiliary16×16; these dimensions do not certify client bounds/DPI. Initial occlusion received no input. No newly discovered product defect requiring code correction in the exercised branches.

## Verification and preservation

Evidence: debug_output/cad-mvp/selection-snap-cancel-20261122/. **39 observations / 36 returned inputs / 0 input errors / 79 images / 41 distinct contents**. Every recorded input has immediate after-observation; used AX indexes and screenshot IDs are checked against the preceding observation.

Fresh audit verifies373frontend source pins,265prior evidence pins,46served files and live HTTP index/assets; preservation chain verifies29native/551protected pins, nativeR42clean, HEAD/index, tools/resources/packages and historical proof. Source fixture SHA7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e unchanged. Status keeps historical suffix; master/gates/checklist keep historical prefixes; both matrices remain byte-identical.

No product/config/deployment/build change. Prior42files/515MiniCAD tests/typecheck/build are source-identical historical results, not a fresh test run in this UI-only slice. No agents/staging/commit/install/download/deletion/cleanup or shared core/native/vendor/license/security edits. Initial verifier incorrectly expected an older LINE text index89; actual inspected index187 corrected, initial failed log retained. No native input was retried for that verifier-only issue. Historical verifiers execute in memory with all generated outputs redirected here; pinned old proof remains untouched.

## Remaining gates

Next locally executable acceptance slice: async file/session ownership and stale Open result handling, plus observable failure/revision branches under the existing plan. Held-input/hover/manual gaps above and viewport pan/DPI/exact-size restoration remain open. NativeDWG corpus/privatecontext/regeneration/admission/loadedgraph/Save, license service/actualDB, production/signing/engines/install/cleanmachine gates remain incomplete. User has no externalCAD; local Rust exists. Do not ask again for unavailable externalCAD or claim master completion.
