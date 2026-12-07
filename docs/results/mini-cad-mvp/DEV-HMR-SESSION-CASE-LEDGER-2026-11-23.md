# Dev HMR session fix case ledger

{"PASS":26,"BLOCKED":17,"OPEN":1}. These are slice cases, including16 retained blockers, not historical full-contract totals.

| Case | Result | Evidence layer | Criterion / gap |
| --- | --- | --- | --- |
| HMR-01 | PASS | actual Vite7 HMR module runner | parser/writer dependency HMR retains exact active workspace/tabs  |
| HMR-02 | PASS | actual Vite7 HMR module runner | active store geometry/history/camera/selection/settings retain identity  |
| HMR-03 | PASS | actual Vite7 HMR module runner | old context is invalidated across HMR  |
| HMR-04 | PASS | actual Vite7 HMR module runner | old and new module APIs share the same tab registry  |
| HMR-05 | PASS | actual Vite7 HMR module runner | source, export receipt and notice retain exact ownership  |
| HMR-06 | PASS | actual Vite7 HMR module runner | quote handoff retains exact identity across dependency reload  |
| HMR-07 | PASS | actual Vite7 HMR module runner | active and inactive drawings remain dirty  |
| HMR-08 | PASS | actual Vite7 HMR module runner | switch remains attached and restores inactive map/history/layer metadata  |
| HMR-09 | PASS | actual Vite7 HMR module runner | layer module HMR retains the original metadata WeakMap for old snapshots  |
| HMR-10 | PASS | actual Vite7 HMR module runner | workspaceSession.ts retains both dirty tabs, layer metadata and controller  |
| HMR-11 | PASS | actual Vite7 HMR module runner | layerDocument.ts retains both dirty tabs, layer metadata and controller  |
| HMR-12 | PASS | actual Vite7 HMR module runner | session.ts retains both dirty tabs, layer metadata and controller  |
| HMR-13 | PASS | actual Vite7 HMR module runner | dxfDocument.ts retains both dirty tabs, layer metadata and controller  |
| HMR-14 | PASS | actual Vite7 HMR module runner | dxfStyles.ts retains both dirty tabs, layer metadata and controller  |
| HMR-15 | PASS | actual Vite7 HMR module runner | retained commands execute Undo/Redo after layer metadata module reload  |
| HMR-16 | PASS | actual Vite7 HMR module runner | pre-update detach closure restores legacy store; new module reattaches same tabs  |
| HMR-17 | PASS | actual Vite7 HMR module runner | route-detached HMR retains saved snapshot and reattaches without detached error  |
| HMR-18 | PASS | actual Vite7 HMR module runner | new and close after HMR do not drop old dirty tabs  |
| HMR-19 | PASS | actual Vite7 HMR module runner | pre-reload workspace listeners and unsubscribe remain effective  |
| HMR-20 | PASS | actual Vite7 HMR module runner | Open after HMR attaches a separate source without dropping existing dirty documents  |
| HMR-21 | PASS | actual Vite7 HMR module runner | layer revision counter continues monotonically after reload  |
| HMR-REG | PASS | current-source automated verification | 47 files /552 tests PASS  |
| HMR-UI-LIFECYCLE | PASS | current-source automated verification | React workspace/tab lifecycle10tests PASS; not live Fast Refresh  |
| HMR-TYPE | PASS | current-source automated verification | TypeScript noEmit PASS  |
| HMR-BUILD | PASS | current-source automated verification | Isolated frontend build PASS; not production package  |
| HMR-SAFETY | PASS | current-source automated verification | Three source pins unchanged, two edits backed up and identical to final HMR test copy  |
| DEV-HMR-01-NATIVE | BLOCKED | Computer Use / native GUI | Native/browser React Fast Refresh acceptance <br>Computer Use could not verify current Chrome URL was allowed and stopped before input; no alternate UI transport attempted. |
| DEV-HMR-01-RECOVERY | OPEN | prior native dev incident | Exact recovery of prior unsaved tabs/history <br>Not certified recovered; original native app not restarted. Port1420 remains disconnected to prevent further reload. |
| RID-NATIVE-EXPORT | BLOCKED | native guarded I/O | Native Export/reopen of the revised writer <br>Actual Export returns license verify403 Forbidden; no output exists; no license workaround |
| GR-INTEGRATION-01 | BLOCKED | loaded native DWG session | Loaded DWG edit/Undo/Redo with complete native graph integrated into production app <br>Requires independent preservation admission; existing draft profile rejects loaded documents; prerequisite availability not changed in this implementation slice |
| GR-INTEGRATION-02 | BLOCKED | loaded native DWG Save | Loaded native Save/Save As with exact resource/reference/private-context preservation <br>Requires admitted loaded graph, independent roundtrip/AUDIT and production filing validation; do not use projected styled DXF rewrite; prerequisite availability not changed in this implementation slice |
| DWG-01 | BLOCKED | environment preflight | Independent AutoCAD/BricsCAD/ODA evaluator available <br>No candidate in PATH/uninstall registry or Autodesk directory. Autodesk PowerMill/PowerShape directories exist but no evidenced DWG AUDIT evaluator; prerequisite availability not changed in this implementation slice |
| DWG-CORPUS-r2018-geometry | BLOCKED | hash/provenance corpus inventory | r2018-geometry <br>Missing licensed/provenanced specimen with the required feature combination; prerequisite availability not changed in this implementation slice |
| DWG-CORPUS-r2018-annotation | BLOCKED | hash/provenance corpus inventory | r2018-annotation <br>Missing licensed/provenanced specimen with the required feature combination; prerequisite availability not changed in this implementation slice |
| DWG-CORPUS-r2018-opaque | BLOCKED | hash/provenance corpus inventory | r2018-opaque <br>Missing licensed/provenanced specimen with the required feature combination; prerequisite availability not changed in this implementation slice |
| DWG-CORPUS-r2013-metadata | BLOCKED | hash/provenance corpus inventory | r2013-metadata <br>Missing licensed/provenanced specimen with the required feature combination; prerequisite availability not changed in this implementation slice |
| DWG-03-ORIGINAL | BLOCKED | independent CAD | Independent original DWG baseline/regeneration <br>No independent evaluator; corpus incomplete; internal codec tests cannot substitute; prerequisite availability not changed in this implementation slice |
| DWG-03-ROUNDTRIP | BLOCKED | independent CAD | Independent open-save-reopen affected/unaffected geometry/style/graph comparison <br>No independent evaluator; corpus incomplete; internal codec tests cannot substitute; prerequisite availability not changed in this implementation slice |
| DWG-03-AUDIT | BLOCKED | independent CAD | Independent AUDIT and reference/resource integrity <br>No independent evaluator; corpus incomplete; internal codec tests cannot substitute; prerequisite availability not changed in this implementation slice |
| DWG-03-TEXT | BLOCKED | independent CAD | Native text/font/baseline/spelling/explicit-zero/fit behavior <br>No independent evaluator; corpus incomplete; internal codec tests cannot substitute; prerequisite availability not changed in this implementation slice |
| DWG-03-CONTEXT | BLOCKED | independent CAD | Private context/DIMASSOC/companion/BTag evaluators and annotation viewport behavior <br>No independent evaluator; corpus incomplete; internal codec tests cannot substitute; prerequisite availability not changed in this implementation slice |
| PROD-01-SERVICE | BLOCKED | presence-only preflight | Production license service/public-key/channel/policy configured <br>All9 checked variables absent; user states no production service provisioned; prerequisite availability not changed in this implementation slice |
| PROD-02-SIGN | BLOCKED | Authenticode | Signed EXE/MSI/NSIS production artifacts verified <br>Three inspected EXEs NotSigned; signer configuration absent; no signing/build invoked; prerequisite availability not changed in this implementation slice |
| PROD-03-CLEAN | BLOCKED | independent clean Windows target | Signed package install/restart/runtime/resource/license acceptance <br>No independent clean-machine target or signed production package provisioned; prerequisite availability not changed in this implementation slice |
