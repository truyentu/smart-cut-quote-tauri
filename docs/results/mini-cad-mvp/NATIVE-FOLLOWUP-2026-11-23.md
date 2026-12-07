# MiniCAD Native Follow-up Acceptance — 2026-11-23

Decision: **LOCAL_FOLLOWUP_RECONCILED; MASTER INCOMPLETE**. This pass closes the locally supported checks that could be observed with the licensed diagnostic client. It does not promote unsupported input paths, native fault injection, independent DWG/AUDIT admission, or production release.

## Later acceptance update

The native zero/negative Scale, empty-layer delete (including Cancel/Undo/Redo), and styled export/reopen rows below are now superseded by **PASS** in [NATIVE-TAIL-ACCEPTANCE-2026-11-23](NATIVE-TAIL-ACCEPTANCE-2026-11-23.md). Fresh focused verification: 6 files / 120 tests PASS. Other limitations in this report remain open. The original ledger below is retained as the earlier checkpoint.

## Verification baseline

- Fresh Computer Use target: `debug_output/cad-mvp/license-diagnostic-20261123/smart-cut-quote-dev.exe`; license state `active`; fresh target selection and restart binding recorded in `debug_output/cad-mvp/native-followup-20261123/runtime-selection.json` and `async-restart/restart-result.json`.
- Disposable managed-DXF fixtures were used. The four-entity source hash is `FD4EA7D2...082B9`; the three-visible disposable hash is `0591E6E9...70511B`; the curve fixture hash is `7022F26A...72905E`. Source preservation is recorded in each result JSON.
- Full MiniCAD suite: **44 files / 528 tests PASS**, exit code 0 (`minicad-full.log`). TypeScript `--noEmit`: exit code 0 (`typecheck.log`). `npm run build:plain`: exit code 0; Vite emitted only the existing chunk-size warning (`build.log`).
- The three result JSON files are valid JSON after normalizing their `capturedAtUtc` metadata.

## Acceptance ledger

| Workstream / case | Native observation | Model/automated evidence | Result | Limitation or boundary |
| --- | --- | --- | --- | --- |
| Selection: single click LINE/CIRCLE and clear | Selection count and geometry remained stable; empty canvas cleared selection | Selection/runtime tests pass | PASS | Disposable fixture current layer is `0`; no source mutation |
| Selection: endpoint snap and Escape | Endpoint marker/label appeared at WCS `0,40`; first point accepted; Escape canceled prompt | Precision and snap tests pass | PASS | No history/dirty mutation on cancel |
| Selection: Shift-held add/toggle/remove | Not exercised | No native promotion | NOT_RUN | CUA Windows wrapper reports held clicks unavailable |
| Selection: hover/live snap | Not exercised | Model snap coverage only | NOT_RUN | Native App API exposes no supported pointer-move operation |
| Selection: middle-button pan | Not exercised | Camera/model invariants covered by tests | NOT_RUN | CUA drag has no mouse-button option; left drag is not a pan substitute |
| Selection: pan/DPI profile comparison | Not exercised | No native profile evidence | NOT_RUN | Client bounds and DPI are not exposed by current CUA AX |
| Async/session: full application restart | Fresh target after restart reopened the managed AC1015/mm DXF; 3 entities and clean state read back; one edit, Undo, Redo and Escape were rechecked | 7 files / 44 focused async/session tests PASS; full suite PASS | PASS (restart slice) | Managed-DXF/session recovery only; no DWG claim |
| Async: deferred stale-open/write fault injection | No supported native injection boundary available | Ownership, malformed/read/write/stale guards pass in `async-focused.log` | NOT_RUN (native) | No production fault hook, ACL change, disk fill, or destructive refusal was introduced |
| Curves: ARC/CIRCLE readback and valid creation | Analytical ARC/CIRCLE fields visible; valid Circle2P/ARC committed as transactions | Curve geometry/runtime/canvas/DXF persistence tests pass | PASS (core) | Curve hover/midpoint native case remains NOT_RUN |
| Curves: lower-bound refusal, export/reopen, Undo/Redo | Refusal left entity/history/dirty state unchanged; exported curves reopened with geometry/style; Undo/Redo restored snapshot | Full suite PASS | PASS | Hover candidate capture unavailable |
| Transforms: Rotate/Mirror/Scale positive path | Preview/apply, mirrored count `6 -> 12`, positive scale factor `2`, styles retained; Undo/Redo observed | Transform/advanced runtime and geometry tests pass | PASS (core) | Native negative/zero Scale branch not rerun; opaque UUID equality remains model evidence |
| Layers/Properties: flags, create/edit, mixed refusal, Match/Isolate/Restore | Layer Manager readback for `0`/`CUT`; `QA_TEMP` create/edit; Undo restored two layers/current `CUT`; mixed selection refused atomically | Layer/advanced/DXF persistence tests pass | PASS (observed slice) | Native delete-layer row not separately exercised; styled export after temporary branch not rerun |
| Full native Curves/Transforms/Layers contracts | Core supported slices observed; limitations recorded above | **44/528 PASS** | PARTIAL | Remaining NOT_RUN rows prevent full-contract promotion |

## Evidence files

- Selection/Snap: `debug_output/cad-mvp/native-followup-20261123/selection-snap/selection-snap-result.json` and `action-log.txt`.
- Async/restart: `debug_output/cad-mvp/native-followup-20261123/async-restart/restart-result.json`, `restart-action-log.txt`, and `async-focused.log`.
- Curves: `debug_output/cad-mvp/native-followup-20261123/curves/curves-result.json` and `action-log.txt`.
- Transforms: `debug_output/cad-mvp/native-followup-20261123/transforms/transforms-result.json` and `action-log.txt`.
- Layers: `debug_output/cad-mvp/native-followup-20261123/layers/layers-result.json` and `action-log.txt`.

## Release decision

The local follow-up is complete at its observable boundary. The project remains incomplete because Shift-held/hover/pan/DPI, native deferred fault injection, native negative Scale, native layer delete and styled native export rows are still explicitly `NOT_RUN` or partial. Native DWG/AUDIT admission remains **BLOCKED** without an independent CAD evaluator/corpus. Production signing, service, and clean-machine gates remain **BLOCKED/NOT_RUN**. No source code, license guard, fixture source, or production configuration was changed in this follow-up.