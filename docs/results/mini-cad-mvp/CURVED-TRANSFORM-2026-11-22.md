# Mini CAD ARC and straight Polyline transforms — 2026-11-22

Continuation of the [master](../../plan-mini-cad-completion.md) and [slice plan](../../plan-mini-cad-curved-transform-acceptance.md), following [ARC Properties](ARC-PROPERTIES-2026-11-22.md). Evidence-only; no product/build/deployment changes.

Native HWND4195862 selected original ARC dxf:16 and closed straight Polyline dxf:17. Each operation used Preview then one Apply, one Undo to clean, Redo, analytic individual Properties inspection and final Undo to original clean. Rotation and Scale retain both IDs. Mirror retains all four source IDs and adds two unique local UUIDs; Undo removes only those copies, Redo restores the same UUIDs.

| Operation about(105,65) | Native ARC Properties | Native Polyline Properties |
| --- | --- | --- |
| Rotate +90° | center105,65/R10;CCW90→0;sweep270 |4vertices/closed;first150,80 |
| Scale2 | center105,65/R20;CCW0→270;sweep270 |4vertices/closed;first135,-25 |
| Mirror axis(105,65)→(105,75), retain source | center105,65/R10;CCW270→180;sweep270 |4vertices/closed;first90,20 |

Mirror ARC UUID `9bec6bb3-f9fa-4083-875d-a3d1bb6af8f7`; Polyline UUID `57421b2b-220e-47fb-9571-de8f0e459046`. Original ARC remains105,65/R10/0→270 and original Polyline returns4closed/first120,20. ARC raw appearance stays CUT/#0000ff/Continuous/0.13; Polyline stays CUT/ByLayer/ByLayer/ByLayer. Those same individual Properties were inspected after Redo. Preview retained the clean source tab and four original IDs; displayed candidate geometry was separate. Transient-tool Undo availability is not treated as proof of committed history.

UI exposes only vertex count, closed and first vertex, not every Polyline vertex. Three evidence-only model probes load the actual four-types.dxf through inspectDxf, call the maintained calculateTransform and compare every expected ordered vertex with tolerance, ARC center/radius/native angles/sweep, IDs/raw styles/visibility/lock and source immutability. **3/3PASS**, source-consistent. Rotated vertices150,80;150,110;125,110;125,80. Scaled135,-25;195,-25;195,25;135,25. Mirrored90,20;60,20;60,45;90,45. This supplements native observations; it does not introspect hidden native runtime vertices or certify opaque metadata/nativeDWG identity. Mirror erase-source and numerical/broader permutations remain outside this slice.

Evidence `debug_output/cad-mvp/curved-transform-20261122/`:89 observations,60 exact attempted/observed actions,zero input errors,31 screenshot paths/30 distinct contents. Accessibility lag required fresh observations; list scrolling exposed copies before clicking. No unknown mutation was replayed. Final corrected source4clean/0selected/CUT/506%/Selectidle/inputempty/Advancedclosed/Undooff/Redoon. Original HWND525134 remains4clean/CUT/635%/Redo. SourceSHA256 `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e` unchanged; no file output/stage/export/database action.

`audit.cjs --docs` verifies actual geometry/style/ID sets, Preview separation, single-transaction clean Undo and exact Mirror UUID Redo;372source/29native/551protected/15older pins;HEAD/index/cleanR42;inputs/EXEs/outputs/assets/review;prior ARC/history/identity/focus verification/ledgers/images/reports;model evidence and exact historical status suffix. Prior509MiniCAD/typecheck/plainbuild evidence remains scoped to identical source/build pins; full suite/build not rerun for evidence-only work. Whole-product654PASS/28knownFAIL is historical.

The first docs-reconciliation audit failed because the new script used shortened function names absent from the registry. `audit-correction.json` records the error and exact correction to F-ROTATE-ANGLE/F-MIRROR-AXIS/F-SCALE-UNIFORM. A targeted reconciliation added evidence only; no baseline, UI evidence or acceptance status changed, and the checkpoint generator was not rerun. Final `audit.cjs --docs` passed.

Bounded native F-ROTATE-ANGLE/F-MIRROR-AXIS/F-SCALE-UNIFORM ARC/straightPolyline branches accepted within those observations. Original totals **19PASS/11NOT_RUN**, all46 complete contracts NOT_RUN. Selectedpublication/license/actualDB, standalone clean-machine and nativeDWG corpus/privatecontext/regeneration/admission/loadedgraph/Save remain incomplete. User has no independent CAD. No agents/staging/commit/install/cleanup/native/security/license/protected-source change. Continue remaining locally observable approved acceptance.
