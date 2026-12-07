# MiniCAD native transform guards — 2026-11-23

Result: **PASS for the bounded native guard cases below**, licensed Save v2 development client. Full native contracts and master acceptance remain incomplete.

## Runtime and evidence

- Existing Save v2 client, window132220, PID12076, localhost:1420/cad. Official Computer Use `node_repl` + `@oai/sky` worked.
- Active disposable `save-lock-managed.dxf`, AC1021/mm, 7 entities; selected LINE on layer0 and Circle120,80/R5 on CUT_QA_STYLE.
- Two prior tabs preserved, including dirty `native-tail-input.dxf`.
- Evidence: `debug_output/cad-mvp/native-guards-20261123T060609/`; observations.json contains 33 observations and screenshot metadata. Images were inspected in the tool transcript, not saved separately.
- Observed screenshot bounds1073x932, origin7,26, zoom506%; DPI was not measured or changed.

## Native acceptance

| Case | Result | Observed postcondition |
| --- | --- | --- |
| Make locked layer current | PASS | Lock layer0 as one dirty transaction, then Make current0 refused: `Layer đích phải local, bật, thawed và không khóa.` Current remained CUT_QA_STYLE; selection2 and count7 retained. |
| Mixed-selection Transform guard | PASS | Rotate base0,0/90 degrees with LINE on locked layer0 and unlocked Circle refused the whole set: `Toàn bộ selection phải hiển thị, không khóa và không thuộc xref. Không sửa một phần.` Apply disabled. Cancel then one Undo returned clean, Undo disabled/Redo enabled, demonstrating no extra Transform transaction. |
| Rotate360 no-op with existing Redo | PASS | After undoing the layer lock, Rotate base0,0/360 reported `Transform không thay đổi geometry (no-op); không thêm history.` Apply disabled. Cancel retained clean count7/selection2 and enabled Redo. |
| Mirror coincident axis | PASS | Axis0,0 to0,0 refused with unsupported/degenerate/bounds diagnostic; Apply disabled. Count7/selection2 and clean tab retained. |
| Mirror positive control and invalidation | PASS | Axis0,0 to0,10 previewed2 entities and enabled Apply. Editing endpoint back to0,0 immediately disabled Apply; Preview again refused. No Apply was submitted. Cancel retained clean drawing and Redo. |
| Redo survives both tools | PASS | Actual Redo replayed the layer-lock transaction and dirty marker. Layer Manager visually showed layer0 locked, CUT_QA_STYLE current/unlocked. Close Manager then one Undo returned clean count7/selection2, disabled Undo and enabled Redo. |

During an active Transform, toolbar Undo is enabled to cancel the active operation and Redo is disabled. The history assertions above use idle state after Cancel, plus actual Redo/Undo execution, rather than interpreting those active-tool buttons as history loss.

The Mirror status message from the prior successful preview briefly remains after field editing, but Apply is disabled immediately; a new Preview supplies the refusal diagnostic. No stale Apply was possible through the observed UI.

## Verification and preservation

Fresh focused regression: **6 files / 109 tests PASS**, exit0, duration29.60s, one worker, sequential files. Suites: transformGeometry, transformRuntime, transformCanvas, layersRuntime, layerDocument, layersCanvas. Command: existing Node24.22.3 running `node_modules/vitest/vitest.mjs run` with these files under `src/components/mini-cad/__tests__/`, `--maxWorkers=1 --no-file-parallelism --reporter=verbose`. focused-tests.log is UTF-16LE from Windows PowerShell redirection; focused-tests.exit.txt records0.

audit.json verifies the native diagnostics/history/count conditions, regression result and all6 unchanged SHA256 pins: transformController.ts, layerController.ts, transformGeometry.ts, managed QA DXF, original QA input and original styled export. Managed DXF remains `F116849A112BAC06E62D36D006D076DE0B2CDADD414839A6DD010F9527DE68C9`.

No product/test/config/license edits, Save/export, restart, deletion, cleanup or commit. Prior full44/528, typecheck and build evidence retained, not rerun for this evidence-only work. Final app: same3 tabs, active clean7 entities/2 selected, Select, CUT_QA_STYLE, layer-lock transaction available in Redo. The initial1-object selection was expanded to2 for this acceptance; it was not restored to1.

## Limits and remaining work

Native evidence proves visible diagnostics, count/selection, dirty/history controls and layer flags. Opaque entity identity and exact full in-memory snapshots were not read from the native UI; separate model tests cover those contracts. No full Transform/Layer contract promotion is made.

Held Shift, hover/live snap, middle pan and changed DPI profiles remain NOT_RUN with current supported input API. Deferred native A-to-B-to-A completion, corrupt readback, partial-write/disk-full/crash durability, broader Curves/Transforms/Layers contracts and independent DWG/AUDIT/production gates remain open. Historical aggregate matrix/full-contract counts remain unchanged.
