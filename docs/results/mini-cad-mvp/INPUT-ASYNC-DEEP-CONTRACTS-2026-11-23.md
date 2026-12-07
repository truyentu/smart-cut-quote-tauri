# MiniCAD input and async fault contracts — 2026-11-23

Result: **14 new component/orchestration cases PASS; native input and advanced deferred-fault acceptance remains open.** No product behavior was changed.

## Native capability check

Official Computer Use (`node_repl` + `@oai/sky`) returned the existing Save v2 client and freshly selected window132220. Read-only AX observation confirmed3 tabs: dirty native-tail-input.dxf, clean native-tail-style-export.dxf, active clean save-lock-managed.dxf with7 entities/2 selected; current CUT_QA_STYLE, Undo disabled/Redo enabled. No native input was sent; no Save/export/restart occurred.

The bundled sky window2 API still cannot represent the requested native gestures:

| Native case | Status | Exact missing capability |
| --- | --- | --- |
| Held Shift while picking | NOT_RUN | press_key supports a completed chord; there is no keyDown/keyUp to hold Shift across a separate click. |
| Hover/live pointer snap | NOT_RUN | No pointer-move method. A click or left drag is not an equivalent hover test. |
| Middle-button pan | NOT_RUN | click supports middle, but drag has no mouse_button and there is no separate buttonDown/move/buttonUp sequence. |
| Changed DPI profiles | NOT_RUN | No supported API to control/read Windows DPI. Prior maximize/restore is resize evidence only. |
| Native deferred completion/corrupt readback | NOT_RUN | No controlled deferred native command boundary. Existing native sharing faults are retained separately; this run adds no production fault hook. |

The existing Shift contract is **remove selected matches only**. A Shift-pick on an unselected entity does not add it. The earlier broad plan's add/toggle wording must not be used as the expected product behavior.

## New component input contracts

File: `smart-cut-quote/src/components/mini-cad/__tests__/inputViewportContracts.test.tsx`.

The rendering stub supplies mouse events, while production MiniCadCanvas handlers, screenToWorld, snap/selection session and Zustand store remain real. Seven cases passed:

- Endpoint, midpoint and center live snap report exact WCS coordinates; pointer leave and session Escape remove the overlay without creating geometry/history. Repeated at simulated devicePixelRatio1/1.25/2.
- Middle pan at zoom2 changes camera from0,0 to-30,-20 for CSS delta60,-40; button release stops pan. WCS selection, Shift removal-only behavior and endpoint snap remain correct after pan; geometry, Undo and Redo references unchanged. Repeated at simulated DPR1/1.25/2.
- Pointer leave cancels active pan; later move/up events cannot resume camera movement.

Simulated DPR is an environment invariance check at the CSS-coordinate boundary. These tests **do not render Konva, validate physical pixels, or measure Windows DPI**. They cannot promote native Shift/hover/pan/DPI rows.

## New deferred async fault contracts

File: `smart-cut-quote/src/components/mini-cad/__tests__/asyncFaultContracts.test.tsx`.

The actual useCadFiles orchestration, DXF parser/writer/readback checks and workspace/history remain real. Dialog/IPC and disk bytes use deterministic test doubles, with explicit deferred promises rather than timing sleeps. Seven cases passed:

| Injected case | Verified invariant |
| --- | --- |
| Canceled old read rejects after a newer inventory | New pending object, empty error, operation/open lock and document remain intact; no extra tab admitted. |
| Save finishes after A-B-A | Old source receipt and baseline retained; exact active entities/history retained, dirty tab refuses close; operation unlocks. |
| Save As finishes after A-B-A | Same invariants; new output is not published as the active source. |
| Replace returns corrupt content | Source/baseline/history retained; visible error and dirty open drawing. |
| Replace writes corrupt disk bytes | Independent readback rejects; source/baseline/history retained. |
| Independent readback rejects after successful replace | Error reported, dirty tab retained and operation unlocks. |
| Edit then Undo while independent readback is delayed | Equal geometry is insufficient to accept the old completion; newer history/Redo retained, old source/baseline kept, dirty tab remains open. |

For late Save/Save As, dispatch already completed and the test verifies that output bytes were written. Rejecting a stale receipt protects in-memory ownership; it **does not roll back disk bytes**. Corrupt-disk and failed-readback cases also retain their disk-side consequences. No rollback or crash-durability claim is made.

## Evidence and verification

Evidence directory: `debug_output/cad-mvp/input-async-deep-20261123T062010Z/`. Native capability/read-only state in native-capability-check.json; source/fixture pins in baseline-pins.json. New focused run: **2 files /14 tests PASS**, exit0,6.34s; new-contracts.log and new-contracts.exit.txt. Logs redirected by Windows PowerShell are UTF-16LE.

Product `tsc --noEmit` exit0. Its existing config excludes test files; the new tests are executed/transformed by Vitest. No production build was rerun for test-only changes. No license/config/native command edits, cleanup, deletion, staging or commit.

Full MiniCAD verification completed: **46 files /542 tests PASS**, exit0,342.69s. Command: existing Node24.22.3, `node node_modules/vitest/vitest.mjs run src/components/mini-cad --maxWorkers=1 --no-file-parallelism --reporter=verbose`. See minicad-full.log and minicad-full.exit.txt. The long run included179.33s import time; no product correction or test retry was needed. audit.json verifies12 checks, including6 unchanged source/fixture pins, all3 exit codes and focused/full test counts; new test hashes are recorded.

## Remaining acceptance

Native held-input, hover, middle pan and actual DPI need a capable supported input runtime or supervised manual acceptance. Native deferred races, corrupt readback, partial-write/disk-full and crash durability need controlled native fault execution. This report adds model/component evidence, not native promotion. Full Curves/Transforms/Layers and independent DWG/AUDIT/production gates remain open; historical20 PASS/10 NOT_RUN and46 full contracts are not recalculated here.
