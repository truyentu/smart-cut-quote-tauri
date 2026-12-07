# MiniCAD native I/O fault recovery — 2026-11-23

Result: **NATIVE_SAVE_REPLACE_FAILURE_AND_EXPORT_READ_FAILURE_PASS** for the licensed Save v2 development client. Master acceptance remains incomplete.

## Scope and runtime

Follow-up to [input/async acceptance](INPUT-ASYNC-ACCEPTANCE-2026-11-23.md). This run tests real filesystem errors through the native UI, without changing product code, injecting an IPC mock, changing ACLs or license configuration, or touching original files.

- Fresh inventory: Save v2 client, window 132220, PID 12076, localhost:1420/cad.
- Evidence: `debug_output/cad-mvp/save-lock-20261123T052814/`.
- `native-observations.json`: 35 observations, AX text and screenshot metadata. Screenshots were inspected in the tool transcript, not saved as image files.
- Five baseline pins: useCadFiles.ts, dxfFileSession.ts, cad_part_file.rs, native-tail-input.dxf and native-tail-style-export.dxf.
- Two existing tabs were preserved, including the separate dirty QA source tab.

## Native acceptance ledger

| Case | Result | Evidence |
| --- | --- | --- |
| Isolated managed baseline | PASS | Opened disposable save-lock-source.dxf, then Save As to new save-lock-managed.dxf. Clean 6-entity file was byte-identical to source. Original tabs retained. |
| Save with target replacement blocked | PASS | Added Circle center120,80/R5, giving 7 entities and dirty marker. Held a read handle with FileShare.ReadWrite but no Delete sharing. Ctrl+S reached native ReplaceFileW and returned os error32. Dirty revision and Undo stayed available; target bytes remained at the 6-entity baseline. A complete 7-entity save-stage remained on disk. |
| History after failed Save | PASS | Ctrl+Z restored 6 entities, clean baseline and enabled Redo. Ctrl+Y restored 7 entities, dirty marker and enabled Undo. Failed Save did not consume history. |
| Dirty-close Save failure | PASS | Close QA tab -> Save with the same lock produced a second failed native replacement. Dialog and tab remained; target bytes were unchanged; a second recovery stage retained the complete revision. No Discard action. |
| Retry Save after releasing lock | PASS | Closed the test handle, then Save in the still-open dirty-close dialog. Native save/readback succeeded and only QA tab closed. UI reported saved-and-closed; two prior tabs retained their state. |
| Reopen recovered Save | PASS | Native inventory: AC1021/mm, 7 entities: LINE1/CIRCLE3/ARC2/LWPOLYLINE1, 2 layers. Opened clean; selected new Circle, Properties read Center120,80/Radius5, CUT_QA_STYLE, raw ByLayer/effective green. |
| Export source-read failure | PASS | Held a second read handle with FileShare.None on this QA file. Export to new read-fault-copy.dxf returned native Failed to read DXF file / os error32. File directory listing was identical before/after: no output and no new stage. Active clean drawing remained 7 entities/1 selected; history disabled. |
| Export retry after releasing read lock | PASS | Released handle, repeated Export to the same previously absent path. UI reported exported-and-verified; output and source were byte-identical. Clean drawing and Circle selection retained. |

The lock scripts validated the exact resolved QA target before acquiring a handle, had a 300-second automatic release limit, and used finally to dispose handles. Both shell sessions completed exit0 after explicit release signals. Acquisition/release records are retained. These were native filesystem sharing faults; no application fault hook was added.

## Independent disk audit

`audit.json`: **38 assertions PASS**.

- Before and after both failed Save attempts: SHA256 `2427502867331541F4EF8D2085AE4DAB1AF4181A9506BB9D4BB72F0AF41CD994`.
- After successful Save and recovered Export: SHA256 `F116849A112BAC06E62D36D006D076DE0B2CDADD414839A6DD010F9527DE68C9`.
- Independent dxf-parser: all 6 original entities equal by handle/content, layer/linetype tables equal; exactly one added Circle, handle26, center120,80,z0, radius5, CUT_QA_STYLE, colorIndex256/ByLayer, BYLAYER linetype and lineweight -1.
- Both retained failed .save-stage files match the successful recovered revision byte-for-byte. This proves the replacement error occurred after staging, rather than at source admission.
- All 5 source/fixture pins unchanged; disposable source copy unchanged. Both locks released.

Final Export's structured AX tree briefly retained the busy view while document_text and screenshot showed the completed drawing. Final geometry/clean/success assertions use that document text and screenshot; disabled final Undo/Redo was visually observed, not asserted from that transient structured tree. Stable pre-retry AX also showed disabled Undo/Redo. An initial Circle edge click selected nothing; a fresh observed pick selected the Circle and exposed exact Properties. Neither observation required geometry mutation or a product fix.

## Regression

Fresh **7 files / 44 tests PASS**, exit0, duration25.94s, one worker and sequential files:

- fileRequestOwnership, dxfFileSession, dxfOpenFlow;
- exportClose, exportCloseUi, saveSession, saveSessionUi.

Command: `node node_modules/vitest/vitest.mjs run` with the seven files under `src/components/mini-cad/__tests__/`, `--maxWorkers=1 --no-file-parallelism`. Node24.22.3 used from the existing workspace toolchain. See focused-tests.log and focused-tests.exit.txt. No source/test changes; prior full44/528, typecheck/build are retained and were not rerun.

## Remaining scope and handoff

Native delayed A-to-B-to-A ownership, stale revision after disk dispatch, corrupt readback, disk-full/partial-write and replacement crash durability were not exercised by these sharing faults. Held Shift, hover/live snap, middle-button pan and changed DPI profiles still lack supported input/control. Full native Curves/Transforms/Layers contracts and external DWG/AUDIT/production gates remain open; broad historical counts were not promoted.

App has three tabs: the original dirty QA source, original clean styled export, and active clean reopened save-lock-managed.dxf. Active drawing: 7 entities/1 selected, Select, Circle120,80/R5, CUT_QA_STYLE, 506%, successful Export receipt. Output and stages remain as evidence. No cleanup, deletion, commit, product/config/license changes or full app restart occurred in this run.
