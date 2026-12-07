# DXF Save/Save As recheck — 2026-11-23

**PASS for the bounded licensed local development profile. Master incomplete; native DWG and production admission remain separate.**

## Implemented behavior

Save on a new or opened source routes to Save As. Save As creates a new DXF and refuses an existing destination; the original source is retained. Subsequent Save replaces only the managed path. The backend stages in the destination directory, flushes, reads back and publishes; Windows replacement uses `ReplaceFileW`. The frontend verifies the returned path/content and actual disk bytes before updating the saved marker/path. Geometry and layer baselines are both tracked; saving retains Undo/Redo history.

Async results are checked against the captured document/context, entity-map identity and geometry/layer fingerprints. A changed revision keeps its tab open and dirty and cannot receive a stale saved marker. An already dispatched native write can finish before the frontend detects staleness; this guard is not cancellation or rollback of disk I/O. Native injected timing/failure acceptance remains open.

Two Windows path regressions were reproduced and fixed: `canonicalize()` added an extended prefix to the path returned by selected-copy creation and replacement, causing frontend readback validation to refuse an otherwise written file. Both functions now retain the exact caller-facing path while using the canonical parent for I/O. Regression tests failed before the fixes and passed afterward.

## Native acceptance

Official Computer Use was working. The separately built `smart-cut-quote-save-v2.exe` used an isolated local development license profile. No production admission is implied.

| Action | Observed result |
| --- | --- |
| Open recovery source, add CIRCLE | 6 → 7 entities, dirty |
| Ctrl+S on opened source, cancel picker | Existing source path and dirty 7-entity revision retained |
| Retry Save As with new destination | Correct new path, clean marker, Save disabled |
| Undo after Save As | 6 entities, dirty; history retained |
| Ctrl+S on managed copy | Replaced same path without picker; clean |
| Redo | 7 entities, dirty |
| Close dirty tab → Save | Save completed before tab closed |
| Reopen final DXF | AC1015/mm; 7 entities: LINE 5/CIRCLE 2; layer 0; clean |

Disk parser comparison confirms unchanged original/recovery source hashes, saved geometry/style equal to the Undo revision, final geometry/style equal to the Save As revision, and preserved layer table. Final bytes need not equal the earlier Save As bytes because HANDSEED can advance.

Executable SHA-256: `2A7EAC1A8DD1DF339C4FAE26DA18F80794AAB3352394760319C5DA37EA993D49`.
Final DXF SHA-256: `dfcaf4a8cd9ff51e3157b6f9a3308e387dd5f0bac5d67f756fb8dc0a9029d816`.

## Verification and evidence

Run directory: `debug_output/cad-mvp/license-diagnostic-20261123/`.

Structured latest run summary with log hashes: `save-final-verification.json`.

- Full MiniCAD: **44 files / 527 tests PASS**, exit 0, 211.09s; `save-final-minicad-tests.log` and `.exit.txt`.
- Rust actual-disk copy/selected/replace module: **14 tests PASS**, exit 0 (`cargo test --locked --offline --lib cad_part_file -- --nocapture`). This is the application DXF module, not a rerun of the native DWG worktree suite.
- TypeScript `noEmit`: exit 0. Final `npm run build:plain` (tsc + Vite) **exit 0**, 13,446 modules; Vite 53.10s. Logs: `save-final-build-plain.log` and `.exit.txt`. Existing mixed dynamic/static imports and large-chunk warnings remain.
- `saveSession.test.ts` and `saveSessionUi.test.tsx` cover changed source/stale refusal before write, path/content/disk-readback rejection, retry, picker cancel, real mocked replace failure, and late R+1 remaining dirty/open.
- `build-save-v2.json` / `build-save-v2.log`: native development executable build exit 0.
- `save-dxf-recheck-20261123.json` / `verify-save-dxf.cjs`: native observations plus filesystem/semantic comparison, exit 0.
- `save-scope-audit.json`: 547 baseline pins checked, 9 intentional source drifts; two new Save test files were outside the old baseline. Original/prior licensed development executables unchanged. Cargo feature/command registration changes are part of the Save implementation; do not describe all source/config as unchanged.

## Remaining gates

Native injected write/readback/stale faults and application restart/clean-machine recovery were not run. Reopen in the existing process passed. The frozen matrix stays **20 PASS / 10 NOT_RUN**, and all **46 full contracts remain NOT_RUN**; this bounded result does not satisfy every assertion in those contracts. Actual SmartCut database integration, independent DWG preservation/AUDIT, production service/signing/package/clean-machine checks remain open.
