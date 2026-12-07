# Native async fault harness — 2026-11-23

Status: **PASS for the native-command test boundary and frontend orchestration; master remains incomplete.**

The approved test-only seam now exercises managed Save and create-only Export without adding a Tauri fault command or production environment hook. The seam covers staged write, stage sync, publication, final readback and one-shot deterministic faults. `WriteZero` and corruption use disposable temporary directories; no real disk-full condition is induced.

Evidence directory: `debug_output/cad-mvp/native-async-fault-harness-20261123-153500/`.

## Results

| Case | Layer | Result | Evidence |
| --- | --- | --- | --- |
| Deferred native A→B→A; stale B released last | `native-command/harness` | PASS | `native-deferred-read.log`, 2 tests |
| Save after staged write returns `WriteZero` | `native-command/harness` | PASS | `native-cad-part-file.log`, target stayed `old bytes` |
| Save corrupt final readback | `native-command/harness` | PASS | receipt rejected; published corrupt bytes remain explicit |
| Export stage sync failure | `native-command/harness` | PASS | destination absent; source unchanged |
| Export before-publish failure | `native-command/harness` | PASS | destination absent; source unchanged |
| Save crash at stage-sync / before-publish / after-publish | subprocess test child | PASS | child exit `91`; target only old or complete new bytes |
| Export crash at stage-sync / before-publish / after-publish | subprocess test child | PASS | source unchanged; destination absent or complete |
| Existing frontend stale/corrupt/readback matrix | `frontend orchestration` | PASS | `frontend-async.log`, 2 files / 12 tests |
| Full MiniCAD component suite | frontend regression | PASS | 46 files / 542 tests |
| TypeScript noEmit | frontend build check | PASS | exit 0 |

The Rust `cad_part_file` module finished with **22 tests passing**. The subprocess harness exits only the current Rust test child and never terminates the production MiniCAD process. Crash assertions prove complete-file atomicity at the tested phase boundaries, not power-loss guarantees for every filesystem or storage device.

## Scope and remaining gates

Production command signatures and `read_dxf_file` behavior are unchanged. Fault types and deferred-read reducer are compiled under `cfg(test)` only. The frontend tests remain an orchestration boundary and are reported separately from native evidence.

Native DWG/AUDIT, production signing/clean-machine admission, and GUI-level timing/power-loss behavior remain open. This report does not mark the overall MiniCAD project complete.
