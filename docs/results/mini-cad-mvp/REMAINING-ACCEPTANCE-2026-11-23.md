# Remaining local acceptance — 2026-11-23

Latest update: [isolated native QA report](ISOLATED-NATIVE-QA-2026-11-23.md) / [ledger](ISOLATED-NATIVE-QA-CASE-LEDGER-2026-11-23.md). User manual cache cleanup verified; isolated native build PASS. Actual native five-module HMR with active Undo/Redo and final inactive-tab switching PASS, bounded as documented. Revised writer native Export/reopen PASS, with17 independent disk/record verification groups and unchanged source. These results supersede earlier build/tool/Export blocked statements; old pre-fix history recovery, remaining input/DPI and external gates are unchanged.

Decision: **Local work progressed; master incomplete.** This checkpoint supersedes the current-state statements below only where explicitly described. Historical ledgers and evidence remain unchanged.

## Preserving the remaining old native geometry

Official Computer Use inventory returned the Save v2 development window132220. The previous dev window67328 was absent; its process was not present at inspection. The retained Save v2 window exposed only Drawing1,7 entities,0 selected, CUT_QA_STYLE,2 layers,506%, Undo disabled and Redo enabled. These observations do not establish recovery of the prior tab registry or unsaved history.

Native Export created a unique new file:

`debug_output/cad-mvp/remaining-acceptance-20261123/old-session-geometry-copy.dxf`

The final native AX and inspected screenshot reported **Đã xuất và kiểm tra**, the exact output path,7 entities and unchanged Undo-disabled/Redo-enabled state. The original window was retained; port1420 and1425 were not restarted. Native screenshots are in the tool transcript; no saved PNG is claimed. The Windows picker refused the initially typed forward-slash path; normal focused text entry with Windows backslashes succeeded. Nested-dialog accessibility indexes were rejected as unavailable, so fresh screenshot-backed coordinate input was used through the official runtime.

Independent `dxf-parser` and raw-record checks: **7 groups PASS**. Output AC1021/mm has LINE1/CIRCLE3/ARC2/LWPOLYLINE1; every entity geometry/style record and both layer/linetype semantics match the prior `save-lock-managed.dxf` when regenerated handles are excluded. The last Circle remains center120,80/radius5. All output handles are unique and below HANDSEED.

SHA256: `f1c2bbbc7d99b41b3079bc2035106b308eca0dd025f692d4b8b54af0a058116f`.

This is geometry/style preservation of the remaining old window. **Exact prior dirty tabs/history remain unrecovered.** The old frontend generated different handles from the prior managed copy; this export does not certify the revised resource-identity writer or native reopen of that revision.

## Whole-product DB-init test failures

Fresh reproduction: two files/63 tests, **28 FAIL/35 PASS**, exit1. Exactly21 DuplicateDetection and7 EditCost cases reached `@smart-cut/core: Database not initialized. Call initDatabase() first.`

Root cause: the application service files now re-export shared-core services, whose database imports are inside `@smart-cut/core`. The tests still mocked the old app-local re-export modules. Those mocks did not intercept the actual dependencies.

Minimal correction, test-only:

- `duplicateDetectionService.test.ts`: mock and import `@smart-cut/core/database/connection`.
- `editCostService.test.ts`: mock `@smart-cut/core/database`.

All63 existing test cases and assertions were retained. No skip, timeout increase, expected-value change, default adapter, product logic or database/license change. Fresh focused verification: **2 files/63 PASS**, exit0,15.93s.

Whole frontend verification: **58 files /731 tests PASS**, exit0,273.84s, Node26.13.1/Vitest4.1.1, one worker and sequential files with15s per-test timeout. This includes MiniCAD and quote integration. Node emits an experimental localStorage warning; no assertion failed. No product build is needed for these test-only changes. Previous HMR/typecheck/build results remain historical evidence, not rerun claims.

## Remaining cases and boundaries

| Case | Current disposition | Next acceptance / dependency |
| --- | --- | --- |
| OLD-GEOMETRY | PASS, bounded | New native export plus7 independent readback groups; old tab/history recovery excluded |
| DEV-HMR-01-RECOVERY | OPEN | Exact previous dirty tabs/revisions/history not certified recovered; one old native window remains |
| DEV-HMR-01-NATIVE | PASS bounded | Isolated native1425, five distinct module HMR updates; active geometry/style/history and three dirty tabs retained; both inactive histories verified after all5updates. Transient panel mode excluded |
| RID-NATIVE-EXPORT | PASS | Fresh isolated native verified Export/reopen,7entities/2layers,LINE14 end57,20,ByBlock/resources/HANDSEED retained; source unchanged;17disk/record audit groups PASS |
| DB-UNIT-MOCKS | PASS |63/63 existing tests pass after correcting two mock targets |
| PRODUCT-FRONTEND | PASS |58 files/731 tests, exit0,273.84s;1 worker, sequential files,15s per-test timeout |
| INPUT-DPI | OPEN native interaction |100→125→100 environment observation was completed; selection/snap/WCS at125% after controlled restart remains unaccepted |
| INPUT-HOVER-PAN | PARTIAL retained | Held-Shift and bounded middle-pan operator evidence retained; remaining center/post-pan hover/native gesture combinations need supported input or supervised observation |
| ASYNC-HARNESS | PASS retained | Approved cfg(test) native seam/subprocess boundary already passed22 persistence tests plus deferred-read/frontend tests; GUI timing and physical disk-full/power-loss remain outside that evidence |
| DWG / native loaded graph | BLOCKED external admission | Independent evaluator/AUDIT,4 missing provenanced corpus groups and loaded graph preservation admission |
| PRODUCTION | BLOCKED external environment | Production service/configuration, signing identity/package and independent clean Windows target absent |

## Evidence and preservation

Evidence root: `debug_output/cad-mvp/remaining-acceptance-20261123/`.

- `observations.json`: timestamped native observations through the intermediate export state; final receipt is recorded in the official CUA transcript and `preserved-copy-readback.json`.
- `verify-preserved-copy.mjs`, `preserved-copy-readback.json`: independent output verification.
- `license-preflight.json`: existing development profile returns200 and a lease; no key/token printed or copied into evidence. Lease discarded by the diagnostic. No issuer/cache/policy reset.
- `db-tests-before.log`, `db-tests-after.log`, `db-tests-after.exit.txt`: red/green evidence.
- Two `*.test.before.ts` files: exact test before-images.
- `frontend-full.log`, `frontend-full.exit.txt`:58 files/731 tests PASS, exit0.
- `audit-current.mjs`, `audit-current.json`:6 checks PASS, including five final HMR product pins unchanged and exact before/after test-only differences. Preliminary audit attempts used the earlier intermediate pin set and assumed UTF8 PowerShell logs; the final audit uses final-hashes.json and BOM-aware decoding.

At the full-suite run the SSD free space dropped from about1.7GiB to350MiB. No native rebuild, new Cargo target, deletion or cleanup was attempted. No process belonging to an old native session was stopped, no source drawing was overwritten, and no staging/commit or agents were used.
