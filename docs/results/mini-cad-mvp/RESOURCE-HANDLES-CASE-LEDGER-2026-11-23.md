# Resource identity implementation ledger

{"PASS":18,"BLOCKED":16,"OPEN":1}. Includes15 retained external/integration blockers; no blanket native promotion.

| Case | Result | Evidence layer | Criterion / gap |
| --- | --- | --- | --- |
| RID-01 | PASS | current-source automated export/reopen | retains all resource and entity handles across geometry export and repeated reopen  |
| RID-02 | PASS | current-source automated export/reopen | keeps stable layer identity through rename and style edits  |
| RID-03 | PASS | current-source automated export/reopen | allocates a new layer and entity above a raised source HANDSEED without collisions  |
| RID-04 | PASS | current-source automated export/reopen | allocates a newly required linetype without renumbering existing resources  |
| RID-05 | PASS | current-source automated export/reopen | does not reuse a deleted layer identity when its name is recreated  |
| RID-06 | PASS | current-source automated export/reopen | retains an existing supported linetype after it becomes unused  |
| RID-07 | PASS | current-source automated export/reopen | allows allocation-free edits at the final valid HANDSEED and refuses additions  |
| RID-08 | PASS | current-source automated export/reopen | retains legacy resource handles when adding a styled layer  |
| RID-09 | PASS | current-source automated export/reopen | keeps no-op bytes unchanged  |
| RID-10 | PASS | current-source automated export/reopen | keeps a valid source HANDSEED below the scratch allocation floor on geometry-only edits  |
| REG-RESOURCE | PASS | Vitest full MiniCAD | 47 files / 552 tests pass, exit0  |
| TYPE-RESOURCE | PASS | TypeScript | product tsc --noEmit pass, exit0  |
| BUILD-RESOURCE | PASS | Vite frontend build | unique frontend-dist build pass, exit0; existing served/embedded assets untouched <br>Plain frontend assets only; no production Tauri/signing admission |
| DISK-02 | PASS | current-source writer + independent disk parser | Resource handles, raw records, HANDSEED and ByBlock retained;9 check groups pass <br>Automated evidence closes the writer limitation; native Export/reopen of this new revision remains separately blocked |
| RID-NATIVE-OPEN | PASS | native fresh process | 7-entity/2-layer DXF opened on fresh instance  |
| RID-NATIVE-EDIT | PASS | native fresh process | LINE endpoint50->57 Preview/Apply; raw ByBlock fields remain preserved  |
| RID-NATIVE-EXPORT | BLOCKED | native guarded I/O | Native Export/reopen of the revised writer <br>Actual Export returns license verify403 Forbidden; no output exists; no license workaround |
| RID-NATIVE-CLEANUP | PASS | native fresh process | Undo restores endpoint50/clean; agent-created instance exits normally  |
| DEV-HMR-01 | OPEN | native dev hot reload | Editing parser/writer reinitialized workspace tab/session metadata; old instance Open returns CAD workspace is detached <br>Active7-entity geometry remained visible, but prior dirty tabs were lost from the tab registry. Exact unsaved revisions/history are not certified recoverable. Disk source/exports intact. No source-session preservation claim for this run; fresh process required for further native acceptance |
| RID-SOURCE-SAFETY | PASS | SHA256 / Git | Five unchanged prior pins, original input bytes and isolated native tracked status unchanged <br>Only dxfDocument.ts/dxfStyles.ts intentionally change among prior pins; current dirty UI metadata preservation explicitly failed under DEV-HMR-01 |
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
