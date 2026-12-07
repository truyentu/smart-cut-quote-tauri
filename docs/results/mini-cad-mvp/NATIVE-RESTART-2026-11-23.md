# Native Save and normal full app restart

Result: **Normal native Save As/Save/close/relaunch/reopen PASS. Master incomplete.** User confirms the DPI feature had already passed; this slice does not repeat it or claim fresh125% interaction evidence.

Subsequent user confirmation: the requested Center hover after middle-pan task also already passed (“task này cũng pass luôn r”). Its current disposition is **PASS, user-confirmed manual acceptance**; no repeat requested. This supersedes the OPEN decision at the end of the earlier observation period below without inventing a new screenshot/gesture trace.

## Executed acceptance

Used the existing isolated QA build and valid development license profile on1425. The old Save v2 process12076/window132220 and dirty HMR QA process13832/window5178038 remain untouched. No product code, license/security policy, build or cleanup changes were needed.

1. Launched separate QA process10964/window2295526. Opened the verified7-entity/2-layer `isolated-native-20261123/native-resource-copy.dxf` through native inventory.
2. Native Save As created the previously absent `native-restart-20261123/restart-managed.dxf`; it initially matched the input byte-for-byte. Preserved `before-save.dxf`.
3. Advanced Geometry Preview/Apply changed LINE14 endpoint57,20→64,20, retaining ByBlock properties. Native Save completed: clean tab/Save disabled,7entities. Preserved `after-save-before-restart.dxf`.
4. Closed this clean QA instance normally using Alt+F4. Official window inventory and a process check confirmed10964 exited before relaunch. No forced termination or dirty document discard.
5. Relaunched the same build as process5172/window395460. Native Open inventory read7entities/2layers from the managed file; a clean drawing opened with Undo/Redo disabled. Selected LINE14: end64,20 and all three ByBlock properties retained.

This is persisted drawing durability across a normal full process restart. Unsaved tab/history persistence, crash recovery and physical power-loss are separate requirements and are not inferred from this case.

## Verification

`node debug_output/cad-mvp/native-restart-20261123/verify-restart.mjs`: **11 groups PASS, exit0**.

- Initial Save As bytes equal the previously verified exported input.
- Managed Save changes only LINE14 group11 from57 to64; all other raw pairs remain equal.
- Current managed bytes equal the snapshot taken before closing the first process.
- Independent dxf-parser reads AC1021/mm/7entities and LINE14 end64,20.
- LAYER/LTYPE records, HEADER/HANDSEED27 and ByBlock62=0/6=BYBLOCK/370=-2 remain unchanged.
- Timestamped native AX records confirm saved-clean state, reopened-clean state and selected endpoint/style.
- Launch records identify distinct processes and confirm the prior test process exited first.
- Original exported source and five product modules retain their accepted hashes.

Managed SHA256: `c45b60a56c785ab7b449f7086501786368420d4d9257c47d07cd64b5f6e98509`.

Evidence: `debug_output/cad-mvp/native-restart-20261123/` contains launch JSON/logs, timestamped `observations.json`, before/after DXF snapshots, managed DXF, verifier and `verification.json`. Native screenshots were inspected in the official tool transcript; no saved PNG is claimed.

## Tool recovery and input handoff

Control Panel was restored from minimized state through the official runtime. Settings executable launch produced no targetable window; no Scale change occurred. User then confirmed prior DPI acceptance and directed continuation, so no DPI repeat is planned.

During reopening, Computer Use intermittently returned `foreground window did not report a process id`. The next fresh screenshot showed the requested file already in inventory, so input was not replayed. One runtime JS reset/rebind recovered stable input; this does not claim a native helper-process restart.

Prepared LINE first-point mode with one-shot Center on the clean restarted drawing. Requested supervised middle-pan then pure center-hover because the supported API has no pointer-move or middle-drag primitive. No operator response or changed camera/Center marker was observed during this run; four timestamped observations retain the original264% view. The observation period ended with this case OPEN. Canceled LINE with Escape; settled native frame showed Select,disabled next-point override,7entities,clean tab,Undo/Redo disabled. Closed test process5172 normally; final official inventory and process checks confirm both10964 and5172 exited while12076 and13832 remain. `final-safety.json` records preservation. No Scale change occurred. Do not confuse a click/left drag with pure hover or middle pan.

## Reconciled async and external gates

| Case | Existing/current evidence | Remaining boundary |
| --- | --- | --- |
| Full native normal restart | PASS this slice | No crash/unsaved-session recovery claim |
| Deferred native A→B→A completion | PASS retained cfg(test) native seam,2tests | Full GUI with deterministic deferred native IPC not run |
| Corrupt final readback rejection | PASS retained native-command harness | Full GUI corrupt-result injection not run; no production hook |
| Partial write/WriteZero and stage failures | PASS retained native-command harness | Physical disk-full not induced |
| Save/Export crash boundaries | PASS retained subprocess child harness | Real app phase crash and physical power-loss not certified |
| DPI feature | Prior PASS confirmed by user; not repeated | No fresh restarted125% run claimed |
| Center hover after middle pan | PASS, subsequent user-confirmed manual acceptance | No repeat; earlier agent observation period had no marker result. No new frame/gesture trace claimed |
| Loaded DWG graph/Save | BLOCKED admission | Independent graph-preservation evaluation required |
| DWG/AUDIT/corpus | BLOCKED external | Evaluator and4missing provenanced groups required |
| Production | BLOCKED external | Service/configuration,signing identity/package,clean Windows target required |

Historical NOT_RUN rows predating the approved native fault harness remain historical; they should not be presented as new implementation tasks. The approved harness report is [NATIVE-ASYNC-FAULT-HARNESS](NATIVE-ASYNC-FAULT-HARNESS-2026-11-23.md).
