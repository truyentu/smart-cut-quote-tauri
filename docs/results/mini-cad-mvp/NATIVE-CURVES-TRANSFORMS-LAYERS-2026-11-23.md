# MiniCAD native Curves / Transforms / Layers acceptance — 2026-11-23

Decision: **PASS for the requested functional branches in the supported DXF development profile; PARTIAL for the complete frozen native contracts.** This is an application acceptance and evidence update, with no product fix or release admission.

## Target and profile

Actual running `license-diagnostic-20261123/smart-cut-quote-dev.exe`, window 67328, licensed local development profile, frontend `localhost:1420/cad`. Input: `debug_output/cad-mvp/native-followup-20261123/curves/native-branches-export-reopen.dxf`, ASCII AC1021 / mm / WCS XY, six entities (one LINE, two CIRCLE, two ARC, one straight closed LWPOLYLINE), layers `0` and `CUT`. Other Save v2 application windows were retained.

Evidence directory: `debug_output/cad-mvp/native-ctl-recheck-20261123/`. The durable accessibility log has 49 timestamped observations. Screenshots were inspected in the tool transcript; no separate PNG files are claimed. Earlier Rotate and layer-flag observations in this same run are described below and recorded in the tool transcript, before durable logging began. Historical runs are explicitly distinguished from this run.

## Acceptance ledger

| Branch | Actual evidence | Disposition |
| --- | --- | --- |
| ARC/CIRCLE creation and geometry | Retained native [curve creation](CURVE-CREATION-2026-11-22.md), [direction/limits](CURVE-DIRECTION-LIMITS-2026-11-22.md), and [native follow-up](NATIVE-FOLLOWUP-2026-11-23.md): analytical center/radius, ARC CW/CCW major locus, Circle 2P/3P, collinear/repeated-point and range refusal, Back/Cancel, transaction Undo/Redo with inspected local UUIDs/styles. This run independently reparsed the actual two ARC/two CIRCLE source and exported results. | PASS for these supported cases; prior native creation retained, not rerun |
| Rotate geometry/style/history | This run selected **both ARC dxf:16 and dxf:1D**, rotated +90 degrees about the entered base `(42.384,50.657)`, Preview then Apply, Undo to clean, Redo. Independent native-export readback confirms both centers, angles, radii and raw styles. Earlier [ARC/Polyline transforms](CURVED-TRANSFORM-2026-11-22.md) retain separate Preview/Apply/Undo/Redo and local-ID evidence. | PASS |
| Rotate invalid/no-op/eligibility | Retained [native guards](NATIVE-TRANSFORM-GUARDS-2026-11-23.md): locked mixed selection refused atomically, 360-degree no-op refused without losing Redo. | PASS for these cases, not rerun |
| Scale invalid/valid/history | This run: selected Circle dxf:15, base `(95,35)`. Factors `0` and `-2` refused with Apply disabled, actual R12/count6 unchanged. Factor2 Preview shows R24 while actual remains R12; Apply R24, Undo R12, Redo R24, count6. Layer CUT and ByLayer style retained. | PASS |
| Mirror invalid/valid/history | This run: coincident `(0,0)`–`(0,0)` refused with Apply disabled. Axis `(0,0)`–`(0,100)` previews Circle `(-95,35),R24`; Apply retaining source gives count7, Undo6, Redo7. Export has exactly one new unique DXF handle and the original six handles preserved. Prior native ARC/Polyline orientation/new local UUID and confirmed erase-source cases remain in the [curved](CURVED-TRANSFORM-2026-11-22.md) and [transform runtime](TRANSFORMS-RUNTIME-2026-11-21.md) reports. | PASS for these cases |
| Layer current/visibility/freeze/lock | This run before durable logging: current CUT Off refused; after Make current0, Off pruned selected ARC and hid CUT; Freeze and Lock remained independent. On while frozen remained hidden; Thaw while locked showed dim geometry; Unlock restored normal rendering. Restored CUT/red/Dashed/0.50/currentCUT before export. Prior guard/history report supplies durable locked-layer refusal and Redo evidence. | PASS for observed sequence; transcript-only fresh flag sequence |
| Rename/style/history | This run on reopened transform copy: staged `CUT` → `CUT_NATIVE_FINAL`, red → green, retained Dashed/0.50; no mutation before Apply. One Apply updates current layer, memberships and effective ByLayer color. One Undo returns original CUT/red and clean tab; Redo restores renamed green layer. Mirrored Circle geometry remains `(-95,35),R24`. | PASS |
| Layer deletion | Retained [native tail acceptance](NATIVE-TAIL-ACCEPTANCE-2026-11-23.md), observations26–32: empty QA layer Cancel retained it; confirmed delete removed it; Undo restored; Redo removed; reserved0 refused. Its native output was independently reparsed again in this run: deleted layer absent, intended geometry/styles unchanged. | PASS for eligible empty-layer lifecycle; native actions not rerun |
| Export/reopen geometry and styles | This run exports two new files, admits each through native inventory, opens each as separate clean tab. Both have7 entities/2 layers. Styled copy current `CUT_NATIVE_FINAL`, green/Dashed/0.50; selected mirrored Circle raw ByLayer/effective green and center/radius correct. Explicit-blue ARC retains explicit Continuous/0.13; unchanged LINE and all four Polyline vertices are compared on disk. | PASS |

## Exact geometry and file verification

`verify-readback.mjs` uses the existing **independent dxf-parser**, analytical expectations, and raw DXF LAYER/LTYPE records. Fresh run: **9 grouped checks PASS, exit0**, tolerance `1e-9 mm/rad`. It does not call the product transform or export implementation.

The entered rotation base has three decimals. It differs slightly from ARC1D's full-precision original center; consequently that center is **not mathematically fixed**:

| Entity | Before | Exported after |
| --- | --- | --- |
| ARC16 | center105,65 / R10 / CCW0→270 | center28.041,113.273 / R10 / CCW90→0, sweep270 |
| ARC1D | center42.383638928067704,50.6574047954866 / R25.07954866008463 | center42.3835952045134,50.6566389280677 / same radius; both native angles +90 degrees, same CCW sweep |
| CIRCLE15 | center95,35 / R12 | center95,35 / R24 |
| New mirrored CIRCLE22 | absent | center-95,35 / R24, CUT/ByLayer |

`dxf-parser` exposes a signed raw ARC angle difference when end precedes start. Verification compares the CCW sweep modulo2π; the negative raw difference is not treated as a reversed DXF ARC.

| File | SHA-256 |
| --- | --- |
| Original source, unchanged against retained pre-session hash | `acbe64a9a084ec303140461efea3425a0de8a72e0bf1deddbbd89dafbe3d633d` |
| `transforms-export.dxf` | `4ab1ea4f07a91a65f0a1c0c6cc489be18cd9f948d95ae6b01ce3a6959f94ad44` |
| `styled-export.dxf` | `4cc2b58ec90f968d196a8efaa3639ce3245c5ce1c6102049f6307c8fbcb8fe31` |

Fresh automated regression: **11 files / 175 tests PASS, exit0**, one worker,61.16s: curveGeometry, curvesRuntime, curvesCanvas, transformGeometry, transformRuntime, transformCanvas, layerDocument, layersRuntime, layersCanvas, dxfLayerPersistence and dxfArcPersistence. `focused-tests.log` retains the Node experimental localStorage warning; no assertion failed. No new product source change, build, full suite, or TypeScript rerun is claimed.

## Full-contract boundary and next gates

The requested geometry/history/layer/style cases above now have consolidated native evidence for the supported DXF profile. This **does not accept every frozen contract**. In particular:

- Opaque/native DWG document and dependency graph identity, native graph revision rollback and regeneration are not exposed by this DXF editor. Exported handles and inspected local UUIDs do not prove those contracts.
- Broader native context interleavings, mixed/default General Properties, ByBlock/xref and unsupported-family preservation, curve near-collinear tolerance permutations, and armed-point/modal/focus combinations remain unaccepted. Existing component/model tests cover portions; they are not promoted to desktop evidence.
- Independent native DWG open/save/reopen/AUDIT and the missing licensed corpus groups remain external dependencies. Production service/signing and clean-machine installation/runtime remain separate open gates. No external gate was executed here.

Therefore Task4's **listed supported DXF branches** are accepted; Task4's **full frozen contracts remain PARTIAL**. Historical original MVP20PASS/10NOT_RUN and all46full-contract NOT_RUN are not silently recounted. The current matrix receives a scoped evidence pointer rather than a blanket PASS.

Final UI: three retained tabs; source input and transform copy have unsaved in-memory changes, while active styled-export tab is clean,7 entities/1 selected, currentCUT_NATIVE_FINAL, Undo/Redo disabled, Select idle, Layer Manager closed. Neither source nor either exported disk file was overwritten after export. No cleanup, install, commit, staging, license/security change, or input into other native windows occurred.
