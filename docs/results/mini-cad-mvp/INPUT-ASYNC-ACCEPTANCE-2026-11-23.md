# MiniCAD Selection/Snap and native source-change acceptance — 2026-11-23

Result: **BOUNDED_NATIVE_PASS; FOLLOW-UP PARTIAL; MASTER INCOMPLETE**.

Scope: Selection/Snap — held Shift, hover/live snap, pan/DPI; then native async faults. Only supported observations are promoted. No product source or test changes were needed.

## Runtime and provenance

- Licensed Save v2 development client, PID 12076, freshly inventoried window 132220; localhost:1420/cad.
- Evidence: `debug_output/cad-mvp/input-fault-20261123-051729/`. `native-observations.json` has 26 observations. Screenshots were inspected in tool output, not persisted as image files.
- Restored capture 1073x932; maximized main frame 1080x1880. These are capture dimensions, **not verified OS DPI profiles**. Zoom remained 506%.
- Baseline: clean `native-tail-style-export.dxf`, 6 entities, 1 selected; separate dirty `native-tail-input.dxf *` tab preserved. Current layer CUT_QA_STYLE.

## Native evidence ledger

| Case | Result | Observed postcondition / boundary |
| --- | --- | --- |
| Selection after maximize | PASS | Canvas click added LINE to selected CIRCLE: 2 selected; 6 entities, no dirty marker or history change. |
| Endpoint acquisition after maximize | PASS | Near-endpoint click produced visible endpoint 10.000,20.000, footer X10/Y20 and LINE next-point prompt. Escape returned Select with 6 entities/2 selected, Undo/Redo disabled. |
| Endpoint acquisition after restore | PASS | Same endpoint acquisition at exact WCS10,20; Escape retained clean geometry/history. Resize evidence only. |
| Held Shift click/region | NOT_RUN | Key chords are available, persistent key-down/up around mouse input is not. DOM tests do not establish native acceptance. |
| Hover/live snap before click | NOT_RUN | No pointer-move API. A snap marker observed after click does not prove hover behavior. |
| Middle-button pan | NOT_RUN | Click supports middle button; drag has no button parameter. Left drag exercises selection. |
| DPI comparison | NOT_RUN | No supported DPI-control/readback profile. Maximize does not prove DPI behavior. |
| Native Open picker Cancel | PASS | Escape canceled the observed picker; same two tabs, active clean drawing, 6 entities/2 selected, Undo/Redo disabled. |
| Native malformed DXF | PASS | Disposable text fixture refused with “DXF framing: thiếu cặp group code/value”; inventory offered only Keep current drawing. Dismiss retained the prior session and separate dirty tab. |
| Native source change between inventory and confirmation | PASS | Valid disposable drift-source.dxf inventory showed AC1021/mm, 6 entities/2 layers. Inserted a group999 comment on disk before admission. Confirm showed source-changed diagnostic, opened no tab, retained 6 entities/2 selected and clean history. |
| Deferred A→B→A / late read ownership | NOT_RUN native | No supported native deferred-completion injection control. Focused automated ownership cases passed separately. |
| Native write failure / readback mismatch / late completion after disk dispatch | NOT_RUN | No supported native fault boundary exercised here. Admission hash drift does not cover these failures. |

## Fault and preservation audit

Only `drift-source.dxf` in this evidence directory was altered. SHA256 before: `2427502867331541F4EF8D2085AE4DAB1AF4181A9506BB9D4BB72F0AF41CD994`; after: `ADCB0A749C01245FDEA2F18FFE96D2048967435F1B707E86A7A2EF961BADE9F7`.

Independent dxf-parser readback accepts the changed file with identical entity content to baseline. The rejection therefore exercises byte/hash drift, not malformed geometry. `source-change-fault.json` records mutation timing. `audit.json` passes 32 assertions, including 5 unchanged pins: MiniCadCanvas, useCadFiles, dxfFileSession, original QA input and styled export. UI checks establish displayed count/selection/history, not full in-memory snapshot or UUID equality.

## Computer Use recovery

An initial coordinate click referenced a 16x16 icon frame and was rejected outside bounds; no input occurred. Fresh capture selected the observed main frame and the click succeeded. A maximized AX LINE click did not activate the tool; fresh screenshot confirmed Select before coordinate activation. Following Restore, capture reported minimized; activate_window and fresh get_window recovered the restored 1073x932 window. No uncertain geometry mutation was replayed. These runtime observations do not establish a MiniCAD defect.

## Automated verification

Fresh run: **10 files / 103 tests PASS**, exit **0**, duration 45.51s, one worker/sequential files. Files: selectionSnap, precisionModes, precisionInput, fileRequestOwnership, dxfFileSession, dxfOpenFlow, exportClose, exportCloseUi, saveSession and saveSessionUi. Output: `focused-tests.log`; exit: `focused-tests.exit.txt`.

Coverage includes simulated Shift removal, zoom/CSS-pixel selection/snap, pointer precision, delayed ownership/cancel and Save/export guards. Automated evidence is separate from native held input, DPI, deferred races and disk faults. Prior full 44 files/528 tests, typecheck and build are retained, not rerun for this evidence/document-only checkpoint.

## Handoff

App remains restored with the same two tabs; exported-copy tab active/clean, 6 entities/2 selected, Select, Undo/Redo disabled. Source-changed diagnostic remains visible. Preserve the separate dirty QA source tab. Disposable drift copy remains changed and unopened. No Save/export, cleanup, deletion, license change, restart or commit occurred in this checkpoint.

Remaining native scope needs supported held-input/move/middle-drag/DPI control or manual acceptance, plus controlled deferred/readback/write fault injection. DWG/AUDIT and production admission remain external open gates. Historical aggregate matrix/full-contract counts were not recalculated or promoted.
