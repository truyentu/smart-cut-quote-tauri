# Mini CAD local entity identity — 2026-11-22

Evidence-only continuation of the [master plan](../../plan-mini-cad-completion.md) and [identity plan](../../plan-mini-cad-native-identity-acceptance.md). Actual Advanced Properties accessibility labels expose full **local DXF editor IDs** (`Select advanced <id>`), although the visible UUID text is abbreviated. This resolves the native UI identity gap recorded in earlier Copy/Delete reports. It does not expose the native DWG document graph or certify its preservation.

## Observed Delete

Corrected app HWND4195862 initially contains `dxf:14` LINE, `dxf:15` CIRCLE, `dxf:16` ARC and `dxf:17` POLYLINE. Selecting LINE+CIRCLE and using toolbar Delete leaves exactly 16/17. One Undo restores the original four IDs and clean state. Canvas click followed by keyboard Delete repeats that exact removal; Undo, Redo and final Undo restore the expected four/two/four ID sets. Restored LINE endpoints are (10,20)–(50,20), layer 0, explicit #a4e7c2, raw ByLayer linetype/lineweight. Restored CIRCLE is (95,35), radius 12, layer CUT, all three raw appearance fields ByLayer.

The same-source/build [selection/Delete run](SELECTION-DELETE-2026-11-22.md), observation `corrected-input-delete-guard`, records focused command input `abc` → Home/Delete → `bc` with four objects/two selections retained. Real-store regression additionally verifies exact object references. Together these satisfy MVP-DELETE-01 within the qualified DXF profile; this MVP extension does not approve an Erase scope.

## Observed repeated Copy

With original CIRCLE+LINE selected, Copy base (0,0) and vectors @0,30 and @0,-30 produce six then eight entities. Sources remain blue; latest copies are yellow and previous copies return to their appearance. Escape ends Copy. Full accessible labels identify the following new objects:

| Placement | Type | Full local ID | Inspected geometry |
| --- | --- | --- | --- |
| @0,30 | CIRCLE | fbe174ea-0307-4ac9-b7fe-aaaa9651e0f0 | Center (95,65), R12 |
| @0,30 | LINE | 7a576957-af10-4c33-8095-a31e8b6e4bce | (10,50)–(50,50) |
| @0,-30 | CIRCLE | c5ae5ded-4aed-420d-a44d-75a3eca44d39 | Center (95,5), R12 |
| @0,-30 | LINE | 1701719b-d9bf-4556-ac8b-3ae47569189d | (10,-10)–(50,-10) |

Every copied CIRCLE retains CUT and raw ByLayer appearance; every copied LINE retains layer 0, #a4e7c2 and raw ByLayer linetype/weight. One Undo removes only placement two; Redo restores its exact two UUIDs alongside the unchanged first batch and original IDs. Two subsequent Undos restore the original four clean objects, demonstrating one transaction per placement. Original LINE/CIRCLE geometry and raw styles were inspected again after cleanup. This satisfies MVP-COPY-01 within this profile.

## Evidence and recovery

Evidence: `debug_output/cad-mvp/native-identity-20261122/`, with 69 ordered observations, 44 exact recorded actions and 40 uniquely named screenshot files/40 distinct contents. Key observations: 3/9/12/16/18/20/22 original/deleted/restored IDs; 24/27 restored properties; 38/40/42 Copy ID sets; 47/50/53/56 individual copy properties; 58/60 cleanup IDs; 62/65 unchanged sources; 68 final corrected session; 69 retained original session.

Before toolbar Undo, the Node kernel reset and explicitly reported that the submitted code had **not executed**. Recovery reimported official Sky, inventoried/selected the actual window and captured fresh state before a single Undo; no mutation was blindly repeated. Some accessibility results lagged one action; fresh observations confirmed state without replaying input. Earlier accepted ledgers were retained, including selection/Delete's accepted 66-observation prefix and its later foreground-only observation 67.

`audit.cjs` checks 372 current source pins, 29 native pins, 551 protected and 15 older protected pins, HEAD/index, clean native R42 worktree, inputs, old/current EXEs, prior outputs, served index/assets, prior verification/report/plan/ledgers/images and historical status suffix. Final `audit.cjs --docs` also verifies the reconciled matrix. No product code or deployment changed; no extra automated suite/build was needed. Prior 509/509 MiniCAD tests, TypeScript/plain build and inline review are cited only for the identical source/build pins. Whole-product 654 PASS/28 known DB-init failures remains historical.

Final corrected window: four clean objects, zero selected, current CUT, 506%, Select idle, empty input, Advanced closed, Undo disabled/Redo enabled. Original HWND525134 retains its four clean objects, CUT, 635% and Redo. Original DXF SHA256 remains `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e`. No export, database publication, source write, selected output/stage, native/security/license change, agents, staging, commit, installation or cleanup occurred.

Only MVP-DELETE-01 and MVP-COPY-01 advance: **17 PASS / 13 NOT_RUN**. All 46 full function contracts remain NOT_RUN. Remaining native editing/lifecycle acceptance continues. Selected publication/actual database is blocked by the existing license service; DWG corpus/private-context/regeneration/admission/loaded graph/Save and standalone/clean-machine release remain open. User has no independent CAD environment; local Rust exists. The earlier development review ZIP predates the canvas-focus fix and is not the current release. The master goal remains incomplete.
