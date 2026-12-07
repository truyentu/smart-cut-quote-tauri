# MiniCAD final automated verification — 2026-11-22

## Latest Save implementation recheck — 2026-11-23

After intentional Save source changes, full MiniCAD is **44 files / 527 tests PASS**, exit 0 (211.09s). TypeScript noEmit exit 0; final `build:plain` (tsc + Vite) exit 0, 13,446 modules, Vite 53.10s. Application DXF actual-disk copy/selected/replace tests: **14 PASS**, exit 0. See [Save recheck](SAVE-DXF-RECHECK-2026-11-23.md) and its run directory for evidence and bounded native acceptance. The older counts and source-unchanged statements below apply only to the original run. Native DWG 378/122 diagnostics and isolated 47-test acceptance were not rerun on this checkpoint; no whole-product green claim is made.

## Original verification — 2026-11-22

All commands used the installed Node 24.22.3 and existing dependencies. Product source/config were not changed. Logs are under `debug_output/cad-mvp/final-finish-20261122/`.

| Check | Fresh result | Log |
| --- | --- | --- |
| Full MiniCAD, Vitest 4.1.1, one worker/file at a time | **42 files / 515 tests PASS**, exit 0; 418.90s | `minicad-suite.log` |
| TypeScript noEmit | **exit 0** | `typecheck.log` |
| Frontend `build:plain` | **exit 0**, 13,446 modules; Vite build 4m35s | `build.log` |
| File/session acceptance, initial concurrent run | **45 PASS / 2 FAIL**, exit 1 | `file-session-acceptance.log` |
| Same File/session acceptance, isolated rerun | **47/47 PASS / 4 files**, exit 0; 75.55s | `file-session-acceptance-isolated.log` |
| Actual-disk Rust managed/selected copy tests | **12/12 PASS**, exit 0 | `backend-compile.log`, `backend-tests.log` |
| Native bounded Rust diagnostics | **378 PASS**, 0 failed/ignored, exit 0 | `native-rust-tests.log` |
| Native Python diagnostics | **122 PASS**, exit 0 | `native-python-tests.log` |

## Reproduce

Cwd: `smart-cut-quote`; prepend sibling `.tools/node-v24.22.3-win-x64` to the command-local PATH.

```powershell
node node_modules/vitest/vitest.mjs run src/components/mini-cad --maxWorkers=1 --no-file-parallelism --reporter=verbose
node node_modules/typescript/bin/tsc --noEmit
npm.cmd run build:plain
node node_modules/vitest/vitest.mjs run --config .acceptance/file-session-async-20261122.config.ts --maxWorkers=1 --no-file-parallelism --reporter=verbose
```

The full run covers the individual workspace/session/Open/export/destination/selection/precision/curves/transforms/layers/quote tests. These do not need separate repeated runs on identical source.

## Failure investigation retained

During concurrent build/native diagnostics the acceptance run failed the asynchronous `Mở lại bản copy` lookup and the dirty-close test's 5000ms timeout. Both passed in the initial full suite. After heavy jobs completed, the exact 47-test acceptance set passed without source changes or relaxed timeouts. This is consistent with resource contention; it is not evidence of a product fix. Retain both logs. Future verification should run heavy stages sequentially on this machine.

Build warnings remain for dynamic/static imports, chunk size >500kB and existing test React act warnings. They did not change exit codes. No fresh whole-product green claim is made: historical non-MiniCAD database-init failures remain outside this test set.

Native diagnostics are not independent DWG/AUDIT admission, and frontend build is not Tauri production/install verification. Matrix stays 20 PASS / 10 NOT_RUN; all 46 full contracts remain NOT_RUN.
