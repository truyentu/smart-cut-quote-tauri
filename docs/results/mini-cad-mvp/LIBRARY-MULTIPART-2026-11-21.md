# Library → Mini CAD → multipart Apply: actual desktop verification

Tested 2026-11-20–21 Asia/Bangkok (evidence timestamps/directory use UTC November20). **PASS for the generated two-part LINE/CIRCLE/mm fixture:** Library Part2 → inventory → selected disc → Move → Cancel review → Back → same-target resume → Undo/Redo → Apply → Library; then Part1 → confirmed read of the actual new working copy. Overall remains **M2_DXF_SUBSET_PARTIAL**. No product source changes in this validation slice.

[Plan](../../plan-mini-cad-quote-apply.md) · [Acceptance matrix](../../mini-cad-mvp-acceptance-matrix.json) · [Evidence](../../../debug_output/cad-mvp/library-apply-20261120/).

## Fixture and desktop result

Locally hand-authored `07-plate-and-disc.dxf`, AC1015, explicit mm, white layer0, CRLF,1083bytes: plate100×60 with R10 hole at(50,30),handles20–24; separate R10 disc at(200,30),handle25. This is not an AutoCAD-exported compatibility corpus.

1. Real native picker imported6entities as two quote rows. Existing unrelated `01-plate-100x60-hole-r10.dxf` remained in the draft. Set Part1 quantity7 and Part2 quantity11 through Library editors; unrelated row stayed quantity1, total19. Material/machine/operations stayed at their default unassigned values.
2. Activated Part2's actual Library **Mini CAD** action. Inventory identified the whole original file (4LINE+2CIRCLE). Explicit Open selected only the disc, with center(200,30),R10. Plate and hole remained visible.
3. Executed `MOVE`,base `0,0`,delta `@5,-5`. Inspector showed(205,25),R10. `APPLY` review correctly listed both rows with quantities7/11, plate area5685.841mm² and disc area314.159mm².
4. Chose **Tiếp tục chỉnh sửa** to cancel review, then **Quay về báo giá**. Library retained all three rows/quantities and focused Part2's name. Reentering that same row resumed the dirty edit without a new inventory. `UNDO` restored(200,30) and clean state; `REDO` restored(205,25) and dirty state. Retained history was exercised, not inferred from an enabled button.
5. Opened review again and activated **Apply vào báo giá**. After native write/readback, app returned to `/library`, focused the intended Part2 name and retained quantities1/7/11, row order, dimensions and selection. All three rows were selected before and after; this test does not prove exclusive selection semantics.
6. Reentered Part2. Source tab rebased to `6b5e095a-5663-4a6f-b6a6-e41702c78b8e.dxf`, with no dirty star,6entities and disc at(205,25). This entry resumed the retained document; it was not a fresh disk reopen.
7. Returned to Library, selected sibling Part1 and activated its Mini CAD action. Its actual inventory referenced the **same new6b5ecopy**. Confirmed Open reread that copy through the native service. CAD then showed Part1 context,6entities/5selected (plate and hole),unselected moved disc,clean source and fresh disabled Undo/Redo. This verifies sibling path rebasing and actual output reopen independently of the Part2 resume.

Input used official `@oai/sky` keyboard/set_value; images used the existing guarded capture-only GDI adapter. Native screenshot/pointer parity remains UNVERIFIED. Tooltip occlusion blocked capture until official Escape dismissed the tooltip; no guard was weakened or uncertain action replayed. Reused task-owned PID13332/window132434,client1080×1857,DPI96; older user/test instance retained untouched. App remains visible on the freshly loaded Part1 working copy. No Save Quote/database action.

## Visual evidence

All listed PNGs were opened and inspected. Identity, EXE hash,foreground,bounds,DPI,81hitpoints,image hash and timestamps are in `.png.json` sidecars. [Visual inspection record](../../../debug_output/cad-mvp/library-apply-20261120/visual-inspection.json) records the separate human/model inspection step; sidecars retain their original capture-only status. [Action observations](../../../debug_output/cad-mvp/library-apply-20261120/live-actions.json).

| PNG in evidence directory | Observation |
| --- | --- |
| `20261120T165340-e4681fd2.png` | Quantities1/7/11 and Part2 Mini CAD focused |
| `20261120T165400-d4ee3199.png` | Whole original source inventory |
| `20261120T165432-ac2be621.png` | Part2 disc selected,center200,30 |
| `20261120T165531-041d8f23.png` | Edited disc205,25; plate/hole unchanged |
| `20261120T165606-bb1c82c2.png` | First Apply review,quantities7/11 |
| `20261120T165937-ef04c9be.png` | Library after canceled review/Back,Part2 focused |
| `20261120T170013-212b65a4.png` | Same-target resume retains edit/history |
| `20261120T170043-80bea497.png` | Undo after resume restores200,30 |
| `20261120T170103-b0c12b59.png` | Redo restores205,25 |
| `20261120T170124-11241027.png` | Second review,Apply focused |
| `20261120T170145-d1060972.png` | Successful Library return,three rows/quantities |
| `20261120T170220-3ebe2de8.png` | Part2 clean retained document/new source tab |
| `20261120T170502-5fe35c4b.png` | Part1 inventory uses identical new copy |
| `20261120T170523-536c6041.png` | Actual new output loaded,plate/hole5selected |

## Independent file verification

[Verifier](../../../debug_output/cad-mvp/library-apply-20261120/verify-native.cjs) ran successfully with installed Node24. It uses installed `dxf-parser` and a separate comparison of **every raw CRLF tag pair**, without the production CAD reader/writer. [Result](../../../debug_output/cad-mvp/library-apply-20261120/native-verification.json) · [Exact retained output](../../../debug_output/cad-mvp/library-apply-20261120/native-output.dxf).

| File | SHA256 | Result |
| --- | --- | --- |
| Original07fixture | `2087390b962e7b2638a0e8b792f60b70cf3a5057ac6a312dc08204fe5e22ab3b` | Unchanged |
| Native6b5ecopy,1083bytes | `213d4928435c5eb3c33363b3c0d02ca0bc60be370165056bd97bc859231598dd` | Actual multipart Apply output |
| Unrelated0482working copy | `891703294307ab835efb8a9c97a4459ebcf10bf08689d367ab9ce8b65fb1beec` | Unchanged |

Exactly two tag-pair values changed: disc center group10 `200→205`,group20 `30→25`. All other records,primitive geometry/handles,version,units,resources,ordering and framing are identical. Plate/hole parsed entities compare equal. Independent parsing and internal native reopen do not establish independent AutoCAD compatibility.

Product sources and native EXE match the preceding successful build's recorded hashes. No fresh frontend build/unit suite was needed or claimed in this source-unchanged slice; previous97/94/20 overlapping results (98distinct cases),TypeScript/build remain historical evidence. Fresh actual-file audit and checkpoint/invariant checks are recorded for this run.

## Open items and boundary

- **Observed preview issue:** Library disc thumbnail is clipped along its lower edge, both before and after Apply. Dimensions remain20×20 and CAD/native geometry are complete. Root cause has not been diagnosed; no full thumbnail-render acceptance is claimed. Track as `QCAD-PREVIEW-001`,next repair candidate before expanding drawing tools.
- Non-default material/machine/operations,changed topology,stale source/settings and real native IO failure branches were not exercised live. Existing automated checks are separate evidence. No ordinal mapping or topology remapping was admitted.
- Cancel review/Back/resume passed; this does not accept all inventory/discard/OS-dialog/failure cancellation contracts.
- Wider AutoCAD DXF/ARC/polyline admission,remaining selection/snap acceptance and all46full approved contracts remain open. Polyline/Rectangle was not implemented in this task.
- Native loaded DWG transaction/production Save stays **BLOCKED**. Index,APPROVALS,nine frozen SPECs,main/native HEADs retained; no staging/commit,agents,installs,deletion or security/license changes. [Invariant manifest](../../../debug_output/cad-mvp/library-apply-20261120/invariants.json).
