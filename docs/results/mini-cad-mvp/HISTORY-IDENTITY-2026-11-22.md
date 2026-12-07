# Mini CAD Draw/Modify history and layout — 2026-11-22

Evidence-only continuation of the [master plan](../../plan-mini-cad-completion.md), following the [local identity checkpoint](NATIVE-IDENTITY-2026-11-22.md). The [slice plan](../../plan-mini-cad-history-identity-acceptance.md) used a separate scratch tab in corrected native HWND4195862. Source tab and original HWND525134 were retained. No product source, deployment or disk drawing changes.

## Actual five-transaction sequence

New Drawing2 starts empty, clean, layer 0, 400%, Undo/Redo disabled. Actual toolbar/tools and typed coordinates create:

| State | Transaction | Native-accessible local IDs and geometry |
| --- | --- | --- |
| 0 | Baseline | Empty, clean |
| 1 | LINE | `3e231edd-4dae-4f9c-a916-99709d2c3fd2`: (10,20)–(50,20) |
| 2 | CIRCLE | Add `7cd32d9d-917d-4283-97da-a2af5afe9b9f`: (95,35), R12 |
| 3 | Move pair @5,10 | Same two IDs; LINE (15,30)–(55,30), CIRCLE (100,45), R12 |
| 4 | Copy pair, base (0,0), @0,30 | Originals retained; add CIRCLE `8110aa5c-f626-4231-9b81-9e42da9036a6` at (100,75), R12 and LINE `0018d8f3-b36d-4d22-85e3-2834cb18a36d` at (15,60)–(55,60) |
| 5 | Delete original pair | Exactly the two Copy UUIDs remain |

Actual Properties show layer 0, #a4e7c2, ByLayer linetype and lineweight for each inspected individual. No style edit was part of the sequence. Mixed selection displays raw color `*Mixed*`; individual displayed values and restoration are compared, without claiming inspection of hidden optional-field representation.

Five Undos restore states 4,3,2,1,0; zero objects, clean tab, Undo disabled/Redo enabled at state 0. Five Redos restore states 1,2,3,4,5 with **the same four full UUIDs**, never replacement UUIDs. LINE and CIRCLE geometry/styles were inspected individually after Draw, Move, relevant Undo/Redo and final copy restoration; screenshots show geometry/enabled states after every committed history transition. UI ID sets are supplemented by the maintained exact object/Map reference regressions; internal references are not directly introspected through the native UI. This accepts MVP-HISTORY-01 for these actual Draw/Move/Copy/Delete paths in the bounded scratch/DXF profile, not all 46 function contracts or native DWG history.

## Layout lifecycle

After Draw+Move, Properties was hidden and shown; Undo/Redo was exercised after each layout change. The actual window was maximized (1080×1880 captured region) and restored (1073×932); Undo/Redo was exercised in both sizes. Advanced selection labels retain the two original UUIDs throughout; geometry moves between the expected Draw and Move positions. Restored LINE and CIRCLE Properties confirm analytic coordinates. The later complete five-Undo traversal proves layout did not add document transactions or prevent return to the clean baseline. Controls and geometry remain usable. This accepts MVP-LIFECYCLE-01 within those actual layout changes. It does not complete MVP-VIEW-01: true client DPI, compact layout and middle-button pan remain unobserved.

## Recovery and evidence limits

The initial New-tab AX click was rejected outside window bounds. A toolbar click brought the corrected window forward without creating a tab; fresh state then allowed one New-tab click. After maximize, AX element coordinates did not follow the returned image: an Undo click was a harmless miss and a Restore click minimized the window. The action ledger retains both explicit errors. Official Sky inventory uniquely selected HWND4195862, activated/rehydrated it and captured fresh state. Screenshot-backed Undo/Redo and Restore then worked. No document mutation was repeated on an unknown outcome. Calling the Advanced opener again did not close it; the actual Close Advanced Properties button was used. Accessibility lag was resolved through additional observations, not repeated mutations.

Evidence: `debug_output/cad-mvp/history-identity-20261122/`; **129 observations, 91 attempted actions, 89 observed completions, two retained error outcomes; 49 screenshot paths/45 distinct contents**. Four files are tiny secondary capture regions from maximized observations; their complete 1080×1880 main regions are also retained. Every image has a unique filename. `recovery-windows.json` and `audit-correction.json` retain recovery and one copied-audit path correction; the first audit failed on an outdated prior-verification hash path, corrected to the exact pinned native-identity verification without changing any baseline or product.

Final five cleanup Undos return Drawing2 empty/clean, then clean Close removes that scratch. Source tab again contains dxf:14/15/16/17, four clean entities, zero selected, current CUT, 506%, Select idle/empty input/Advanced closed, Undo disabled/Redo enabled. Original HWND525134 retains four clean objects/CUT/635%/Redo. Source SHA256 `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e` is unchanged.

`audit.cjs --docs` checks the 372 identical source pins, 29 native pins, 551 protected and 15 older protected pins, HEAD/index, clean native R42 worktree, all retained inputs/EXEs/prior outputs/assets/review evidence, both preceding identity/focus ledgers/images/reports and historical status suffix. It compares the actual ID sets and analytic geometry/style observations and verifies matrix reconciliation. No new product tests/build were run for this evidence-only work; prior509MiniCAD/typecheck/plain build applies only to these identical source/build pins. Whole-product654PASS/28known DB-init failures remains historical.

Only MVP-HISTORY-01 and MVP-LIFECYCLE-01 advance: **19 PASS / 11 NOT_RUN**. All46fullcontractsNOT_RUN. No export/selected output/stage/database/source write, security/license/native source change, agents, staging, commit, install or cleanup. The master remains incomplete: remaining selection/view/snap/cancel/eligibility/lifecycle/fault cases, selected persistence/license/actualDB, standalone clean-machine release and independent DWG admission/graph/Save still require evidence. User has no independent CAD; Rust exists. Continue the remaining locally observable approved work.
