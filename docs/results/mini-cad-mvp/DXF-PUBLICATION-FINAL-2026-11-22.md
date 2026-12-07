# DXF publication final check — 2026-11-22

Fresh backend tests passed **12/12**, exit 0, including selected Unicode output/readback, retained staging, existing identical/different-target refusal, source hard-link alias refusal, invalid/missing-parent paths, invalid content and exactly-one-winner publication races. Tests operated on disposable files under the final-finish debug directory.

Compilation from the main project root, with existing command-local CARGO_HOME/RUSTUP_HOME:

```powershell
rustc --edition=2021 --test smart-cut-quote/src-tauri/src/commands/cad_part_file.rs -o debug_output/cad-mvp/final-finish-20261122/cad_part_file_tests.exe
./debug_output/cad-mvp/final-finish-20261122/cad_part_file_tests.exe --test-threads=1
```

Set `CAD_PART_TEST_ROOT` to the final-finish debug directory before running. `backend-compile.log` and `backend-tests.log` retain output.

Frontend destination/session/workspace tests also passed within the full 515-test run. Native picker opened, but File name element-cache/focus became unreliable; Escape canceled before Save. No selected native output was published or reopened in this run. See `SELECTION-SNAP-FINAL-2026-11-22.md` for exact tool errors. Previous license-service failure is retained as historical evidence, not a fresh network result.

Native successful selected-output/reopen/hash/resource readback, existing-target UI refusal and fault timing remain **NOT_RUN/BLOCKED**. This prevents promotion of the full publication/Save gate. Immutable source policy is unchanged.

## Later inline follow-up

[Picker/Snap/history report](PICKER-SNAP-HISTORY-2026-11-22.md): coordinate focus plus visibly verified Ctrl+A and literal entry recovered File name input despite misleading accessibility focus metadata. The exact new destination was observed and Save clicked once. Fresh native response: `License bị khóa: network error: error sending request for url (http://127.0.0.1:8787/verify)`. No output exists; source bytes/history retained. The current blocker is license network, not filename entry. No security/config changes; publication success/readback still unaccepted.
