# MiniCAD DPI and native async recheck — 2026-11-23

Result: **DPI environment profile observed and restored; native DPI interaction NOT_RUN; focused async/component contracts PASS; advanced native async faults NOT_RUN.** No product behavior or license/configuration was changed.

## DPI profile

Windows Settings > System > Display reported the baseline scale as **100% (Recommended)**, resolution **1080 × 1920**, orientation **Portrait (flipped)**. With explicit user authorization, Scale was changed to **125%**, then restored to **100% (Recommended)**. Settings warned that some apps do not respond to scaling until they are closed and reopened.

The already-running MiniCAD window was observed at the 125% profile through the official Computer Use target. Native AX still reported the preserved active `save-lock-managed.dxf` session: 7 entities, 0 selected, Select tool, current layer `CUT_QA_STYLE`, zoom506%, Save disabled, Undo disabled and Redo enabled. The scaled screenshot showed clipped/reflowed viewport content while the app remained open. Because the app was not restarted (a separate tab `native-tail-input.dxf *` remains dirty), no native click/snap/selection or WCS invariant is promoted as a 125% DPI result. After returning Windows Scale to100%, a fresh MiniCAD AX/screenshot showed the normal 1073×932 view, 7 entities/0 selected, Select/506%, and the same clean/history state.

| Case | Result | Evidence boundary |
| --- | --- | --- |
| Baseline Windows Scale100% | PASS observation | Settings screenshot/readback; 1080×1920 portrait-flipped |
| Windows Scale125% apply/readback | PASS observation | Settings displayed125%; no app restart |
| MiniCAD native interaction under changed DPI | NOT_RUN | Existing app was not restarted; Windows explicitly warned scaling changes require close/reopen |
| Restore Windows Scale100% | PASS observation | Settings displayed100%; fresh MiniCAD state returned to normal view |

## Async verification

Focused automated matrix ran with Node24.22.3 and Vitest single-worker mode:

`fileRequestOwnership`, `dxfFileSession`, `dxfOpenFlow`, `exportClose`, `exportCloseUi`, `saveSession`, `saveSessionUi`, `asyncFaultContracts`, and `inputViewportContracts` — **9 files / 58 tests PASS, exit0, 68.48s**.

The run verifies stale/canceled Open ownership, A-B-A Save/Save As receipt guards, corrupt returned/disk bytes, rejected independent readback, delayed readback around edit+Undo, and simulated DPR1/1.25/2 viewport invariants. It is component/orchestration evidence with deferred test doubles.

The native boundary remains unchanged: `useCadFiles` owns a revision/epoch lock and checks session/context/entity/layer fingerprints; native Rust commands use `spawn_blocking` and perform disk readback, but there is no deterministic native deferred-result or corrupt-readback injection boundary. The product has no production fault hook, and the plan forbids adding one solely for acceptance. Therefore native deferred A→B→A, corrupt readback, partial-write/disk-full and crash-durability rows remain **NOT_RUN**. Existing real Windows sharing-fault evidence remains valid separately.

## Preservation audit

The task evidence directory is `debug_output/cad-mvp/dpi-async-recheck-20261123-141126/` and contains `baseline-pins.json`, `native-boundary-review.txt`, `focused.log`, `focused.exit.txt`, and `audit.json`. The audit records 8 unchanged source/fixture SHA-256 pins, focused exit0, 9 passing files/58 passing tests, DPI observation status and the native-fault boundary reason. No Save/export/restart, deletion, cleanup, source edit, license change or commit occurred.

The project remains **INTERNAL_PASS_EXTERNAL_OPEN / master incomplete**. Actual DPI interaction after a controlled app restart, native deferred races, corrupt readback, partial-write/disk-full, crash durability, DWG/AUDIT and production gates remain open.
