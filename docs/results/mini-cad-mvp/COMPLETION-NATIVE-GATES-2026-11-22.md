## 2026-11-23 — DEV-HMR-01 implemented; automated PASS, native GUI acceptance open

[Fix report](DEV-HMR-SESSION-2026-11-23.md); [case ledger](DEV-HMR-SESSION-CASE-LEDGER-2026-11-23.md). The workspace/tab/attachment runtime and layer metadata WeakMap now survive supported Vite dependency re-evaluation via eager hot.data caching. Context/version advance across module generations; existing geometry/history/source/receipt ownership is retained. Added repeatable smart-cut-quote/scripts/test-cad-hmr.mjs.

Final integrated verification: **21/21 actual Vite HMR checks PASS**, workspace React lifecycle10/10, full MiniCAD **47 files/552 tests PASS**, TypeScript and isolated frontend build PASS, all exit0. Before-fix HMR reproduced6failures/1pass including CAD workspace is detached and layer metadata loss. Source safety: two changed modules backed up; three parser/writer/shared-core pins unchanged; native tracked status clean.

**Native/browser GUI HMR remains BLOCKED_TOOL:** Computer Use could not verify whether Chrome's current URL was allowed and stopped before browser input; no alternate UI transport attempted. The old unsaved tab revisions/history remain uncertified and are not recovered by this fix. Only confirmed project Vite11412/port1420 was stopped before integration; no native app process stopped. Port1420 was not restarted; isolated port1425 was stopped. Do not reload the old native sessions to apply the fix without preserving their remaining state.

Current slice **44 rows:26 PASS/17 BLOCKED/1 OPEN**, including16 retained native-Export/external blockers. This does not recompute historical full-contract totals. Active plan: docs/plan-mini-cad-hmr-session.md. Next acceptance: disposable native/browser session across real React Fast Refresh when Computer Use is available. Styled native Export403, loaded DWG/AUDIT/corpus and production dependencies remain unchanged. Master incomplete.


## 2026-11-23 - Styled DXF resource identity implemented; native acceptance remains open

[Report](RESOURCE-HANDLES-2026-11-23.md); [case ledger](RESOURCE-HANDLES-CASE-LEDGER-2026-11-23.md). Product parser/writer now preserve validated LAYER/LTYPE handles and HANDSEED for supported DXF. Final full MiniCAD **47 files / 552 tests PASS**, identity tests10/10, TypeScript and isolated frontend build PASS; independent current-source disk readback9groups PASS. This closes the automated DISK-02 writer limitation, not native DWG/private graph identity.

**Native Export/reopen of this revision is BLOCKED: license verify403 Forbidden; no output created. DEV-HMR-01 is OPEN:** source hot reload reset the old workspace tab registry; active7-entity geometry remained, but exact prior dirty tabs/revisions/history are not certified recovered. Old instance Open returned CAD workspace is detached. Original window remains running; fresh agent-created instance Open/edit/Undo passed and was closed normally. See docs/BUG_TRACKER.md. No source drawing overwrite, policy workaround, commit, staging or cleanup. Five prior pins unchanged; two modules intentionally edited; native tracked state unchanged.

Current slice ledger **35 rows:18 PASS /16 BLOCKED /1 OPEN**, including15 retained external/integration blockers. Historical ledgers remain immutable. Master incomplete. Active plan: docs/plan-mini-cad-resource-handles.md. Next local work: diagnose dev hot-reload session ownership with disposable sessions; then repeat native Export when valid admission is available. DWG/AUDIT/corpus/production service/signing/clean-machine dependencies remain open.

## 2026-11-23 — Per-case context/style/native-graph acceptance

[Report](CONTEXT-STYLE-GRAPH-2026-11-23.md) and [70-case ledger](CONTEXT-STYLE-GRAPH-CASE-LEDGER-2026-11-23.md): **54 PASS / 1 LIMITATION / 15 BLOCKED**, scoped to this checkpoint. Fresh full MiniCAD46 files/542 tests, isolated Rust native graph32/32, corpus guards8/8 and10 independent disk-readback groups PASS, exit0. Native context/tolerance, ByBlock edit/history/export/reopen and separate xref name/flags refusal accepted;99 timestamped observations. Styled DXF resource table handles regenerate, so exact full native graph identity is not certified. Generated native DocumentSession/graph guards pass in isolation; loaded native app integration/Save remain BLOCKED. Independent CAD/AUDIT absent; corpus2/6 groups; production prerequisites absent and3 inspected EXEs NotSigned. All7 source/fixture/executable pins unchanged; native tracked worktree unchanged. Master incomplete; historical aggregate/full-contract counts unchanged. Evidence: debug_output/cad-mvp/context-style-graph-20261123/.

## 2026-11-23 — Curves/Transforms/Layers native acceptance update

[Consolidated report](NATIVE-CURVES-TRANSFORMS-LAYERS-2026-11-23.md): listed supported DXF branches PASS; full frozen native contracts remain PARTIAL. Fresh11 files/175 tests and9 independent disk-readback groups PASS, both exit0;49 durable observations. Retained creation/delete/guard evidence is identified separately from this run. Original source SHA unchanged; no product source change. Opaque native graph, broader native combinations, DWG/AUDIT and production gates remain unaccepted. This supersedes blanket NOT_RUN wording for the listed supported branches only; historical aggregate counts are unchanged.

# Remaining native and release gates — 2026-11-22

Authority: [retained native plan](../../plan-mini-cad-p0-native-dwg.md), `.worktrees/cad-p0/docs/results/mini-cad-p0/CP2-R42.md`, [completion plan](../../plan-mini-cad-completion.md).

The user has no additional Rust/CAD machine available. Local Rust was subsequently found in `../.tools`; Cargo 1.100.0 and standalone backend tests work. Toolchain absence is **not** a remaining blocker. AutoCAD/BricsCAD/ODA or another independent evaluator was not found. No installation or credential restoration was attempted.

Current [final-local checkpoint](FINAL-LOCAL-2026-11-22.md): native app offline check/build passed,12disk-helper tests passed;507MiniCAD tests/typecheck/plain build on372identical source pins. Wholeproduct serial654PASS/28known DB-initFAIL; two-worker653PASS/29FAIL includes one quote UI-wait failure,isolated8PASS. No product source edits in final-local slice.121native observations/111image files;13original casesPASS/17NOT_RUN,46fullcontractsNOT_RUN. User reconfirms no additional independent CAD environment.

| Work | Evidence still required | Current disposition |
| --- | --- | --- |
| DWG semantic preservation | Independent native text/font/baseline/spelling/explicit-zero and fit behavior, complete regeneration, annotation viewport policy, private context/DIMASSOC/companion/BTag evaluators | BLOCKED for production writable admission; existing numeric/diagnostic tests are bounded |
| External corpus | Still 2/6 groups; missing r2018-geometry, r2018-annotation, r2018-opaque, r2013-metadata, with provenance/license/expected dependencies and source SHA | External specimen gate open |
| Loaded document graph/history | Immutable full native document+graph transactions, exact reference/identity preservation, saved revision and memory policy | Must follow preservation admission; do not implement lossy projected rewrite |
| Native Save/Save As | Staging/sync/reread/semantic validation/no-replace or reviewed working-copy replacement, source policy, revision R versus R+1, failures and recovery artifacts | Disabled; managed DXF Export is not Save |
| Frontend original acceptance |11NOT_RUN: staleOpen,view,selection1/2,snap1,cancel,eligibility,export1/2/3,close |19originalPASS within bounded scratch/DXF profiles. [History/layout report](HISTORY-IDENTITY-2026-11-22.md). Full46contracts,clientDPI/compact/pan/hover/heldinput/fault/revision and broader editing branches remain open |
| DXF destination | Real picker/create-only backend implemented; successful selected publication/reopen,existing-target UI,faults and nativeR/R+1 | BLOCKED_LICENSE: existing guard returns network error at127.0.0.1:8787/verify; Cancel/guardfailure retain source/dirty/history/close. No output/stage; no guard/config workaround |
| SmartCut integration | Maintained settings/idempotency/failure tests and15additional policy/inventory probes pass; actual native non-default DB/Apply/restart evidence missing | Actual bridge/store covered with mockedI/O/DB; no native persistence claim |
| Standalone release | Supported Tauri production asset embedding/package,resource/license prerequisites,launch without1420,independent install/restart | Development review snapshot/ZIP prepared and pinned; not standalone/installed. About2.6GB diskfree,existing targets retained; no fresh standalone build attempted |
| Whole-product quality |28known database-init failures and extra2worker quote-wait failure | Serial654PASS/28FAIL; isolatedquote8PASS; no shared-core source change to hide baseline |

Reproduce the isolated crate from `.worktrees/cad-p0` using existing local wrapper (no install/network):

```powershell
python scripts/cad-p0.py --version
python scripts/cad-p0.py test --manifest-path crates/cad-p0/Cargo.toml --locked --offline -- --test-threads=1
```

Existing Python environment:

```powershell
& './debug_output/CP2-R33-renderer-venv/Scripts/python.exe' -m unittest discover -s scripts/tests -p 'test_cad_p0_*.py' -v
```

These commands were checked against the actual wrapper and existing environment; fresh logs are in the main checkout's `debug_output/cad-mvp/completion-20261122/native-p0-*`. The R42 runner writes exclusively named report files under its native docs directory; do not rerun it without a unique reviewed suffix. This checkpoint ran tests without changing native tracked reports/source.

Local bounded Rust378/Python122tests passed in that completion checkpoint. Native worktree remains clean atR42; these diagnostics do not replace the missing independent preservation/private-context/regeneration/corpus evidence. Development review artifact and clean-machine instructions: [checklist](CLEAN-MACHINE-CHECKLIST-2026-11-22.md). Do not rerun evidence preparation/archiving scripts over their retained before-snapshots or existing archive.

When an independent CAD environment and licensed specimens are available: record application/version, source signature/SHA/provenance, run independent original/open-save-reopen/AUDIT, inspect affected and unaffected geometry/style/text/dependency behavior, retain output/readback hashes, and compare against R42 full serialized snapshots. A screenshot or successful parse alone does not certify private/regeneration semantics. Do not accept G1/G2/P0 or enable loaded DWG Save until those contracts pass.

Selection/Delete correction: [report](SELECTION-DELETE-2026-11-22.md).509MiniCAD/42files,typecheck/plain build PASS on current two-file correction; bounded native focus/input/canvas+toolbar Delete/Undo/Redo and direct typed point accepted. Original matrix15PASS/15NOT_RUN,46fullcontracts remain open. Existing development review archive predates correction. Current disk headroom about1.97GB; no standalone build/cleanup attempted.

Local identity checkpoint: [report](NATIVE-IDENTITY-2026-11-22.md). Native accessible full local IDs and inspected geometry/raw styles accept Delete/Copy within qualified DXF profile:17PASS/13NOT_RUN;46fullcontractsNOT_RUN.69observations/44actions/40images; no source/deployment changes. Native DWG/Save, selectedpublication/license,actualDB and standalonecleanmachine gates remain open.

History/layout checkpoint: [report](HISTORY-IDENTITY-2026-11-22.md). Actual five-transaction Undo/Redo with full local UUID/geometry/style comparison and Draw+Move across Properties/maximize/restore:19PASS/11NOT_RUN;46fullcontractsNOT_RUN. No product/deployment change. NativeDWG/Save,license/actualDB and standalonecleanmachine gates unchanged.

ARC Properties checkpoint: [report](ARC-PROPERTIES-2026-11-22.md). Native center/radius Preview/Apply/UndoRedo preserves inspected local ID/style/angles.19PASS/11NOT_RUN/all46fullcontractsNOT_RUN unchanged; no product change or external gate promotion.

Curved Transform checkpoint: [report](CURVED-TRANSFORM-2026-11-22.md). Actual ARC/straightPolyline Rotate/Mirror/Scale retain inspected local identity/geometry/styles throughUndoRedo;allvertices supplementary3PASSmodel.19PASS/11NOT_RUN/all46fullcontractsNOT_RUN unchanged. No product/deployment or external gate promotion.

Match/view checkpoint: [report](MATCH-VIEW-2026-11-22.md). Native all-four-field Match and layer-view replacement/Restore retain inspected geometry/local IDs/history.19PASS/11NOT_RUN/all46fullcontractsNOT_RUN unchanged. No product/deployment or external gate promotion.

Eligibility checkpoint: [report](ELIGIBILITY-2026-11-22.md). MVP-ELIGIBILITY-01 boundedPASS ->20PASS/10NOT_RUN;all46fullcontractsNOT_RUN. Native whole-batch refusals/retainedRedo plus109maintained+7fixture probes. Latest diskfree6.2GB; prior low-headroom statements are historical. NativeDWG/Save/license/DB/standalonecleanmachine gates remain open.

Standalone debug checkpoint: [report](STANDALONE-2026-11-22.md). Supported TauriCLI offline debug/no-bundle build exit0 and native embedded tauri.localhost dashboard/MiniCAD/Open/LINE UndoRedo smoke accepted. Initial absolute Windows path URL/directory failure retained; probe-only relative path fixed. Source/security/license/servedassets/old sessions unchanged. Production prerequisite presence allfalse; actual startup License blocked. No production channel/signatures/MSI/NSIS/independent install or selectedpublication/DB acceptance. Buildfinalfree2.896GB; minimum1.657GB, no cleanup.20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged. NativeDWG corpus/privatecontext/regeneration/loadedgraph/Save remain incomplete; user has no externalCAD.


## Debug bundle inspection checkpoint - 2026-11-22

[Report](DEBUG-BUNDLE-2026-11-22.md). Cached-tool debug NSIS/MSI exit0; both unsigned, neither installed. MSI actual payload hashes match, converter runtime paths FAIL (_up_/_up_/binaries versus binaries); intentional RED retained. NSIS script confirms defect, compressed payload unextracted. Marker-only app changes retained and original EXE restored exactly. No product change or gate promotion. Next: packaging resource-map fix and isolated payload verification.20PASS/10NOT_RUN/all46fullcontractsNOT_RUN; nativeDWG/Save/license/DB/production/install gates remain open.


## Resource mapping fix checkpoint - 2026-11-22

[Report](RESOURCE-MAPPING-2026-11-22.md). Explicit config resource map fixes converter installed paths. Fresh isolated unsigned debug NSIS/MSI exit0; actual MSI unchanged assertion RED1->GREEN0, exactfour payload paths/hashes match. NSIS script correct; payload unextracted. Earlier failed packages/EXEs/source/core/security/license preserved. This resolves the local packaging-path defect only; no fresh Rust/production build, install/runtime or external gate acceptance.20PASS/10NOT_RUN/all46fullcontractsNOT_RUN; remaining manual/license/DB/production/nativeDWG/Save gates open.


## Curve creation checkpoint - 2026-11-22

[Report](CURVE-CREATION-2026-11-22.md). Actual scratch ARC CW270/CIRCLE2P relative-polar/CIRCLE3P analytic Preview/commit/Properties; invalid/Back/Cancel/activeUndo and threeUndoRedo preserve full localUUIDs/geometry. Scratch closedclean,source sessions retained.80observations/69actions/32images31contents; no product/config/build change. CCW/reorder/numericalbroaderpermutations remain open;20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged. Remainingmanual/license/DB/production/install/nativeDWG/Save gates incomplete.


## Curve direction and limits checkpoint - 2026-11-22

[Report](CURVE-DIRECTION-LIMITS-2026-11-22.md). Native scratch ARC CCW270 / reorderedCircle3P / Circle2P radius-coordinate refusals, Back and R1000000 geometry accepted; threeUndoRedo preserves localUUIDs/styles/geometry; clean scratch closed/source restored.60observations/59inputs/29images26contents; source/config/build unchanged. Zoom to fit for validR1000000 stops at10% with no visible curve: observed issue remains open, next focused RED/GREEN viewport task.20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged; lower-threshold/broaderpermutations/manual/license/DB/production/install/nativeDWG/Save gates incomplete.


## Large-geometry Fit checkpoint - 2026-11-22

[Report](LARGE-GEOMETRY-FIT-2026-11-22.md). Supersedes the earlier pendingFit note:localMiniCAD camera/wheel/fractionalpercentage correction;RED4fail->focused18PASS/full515PASS/typecheck/build0. Newnative329284:C2P R1000000wholecircleFit0.0191%,wheel0.021%/0.0189%,stablelocalUUID/geometry/stylesUndoRedo,clean scratchclosed;four-typeDXF normalFit506%/4clean.33observations/31attempts/29returned/2cachedindexerrors/39images. Current373pins+beforeexceptions/oldassets/evidence/source/native/protected checked;2assetsadded/43retained,temporaryroute restored. Matrix20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged. Remainingmanual/DPI/heldinput/hover/fault/broadnumeric/license/DB/production/install/nativeDWG/Save gates incomplete. Masteractive.


## Compact viewport checkpoint - 2026-11-22

[Report](VIEWPORT-COMPACT-2026-11-22.md). Bounded747×932 native Fit/wheel/picking/Properties scroll-toggle/LINE preview-cancel accepted; same seeded LINE color Redo/Undo preserves geometry and clean source.39observations/36attempts/34returned/2errors/49images40contents. Exact1073×932 restore failed (incidental357px), recovered maximized1080×1880; pan/DPI/very-narrow layout remain unaccepted. Source373/native29/protected551/served46/prior188 pins preserved; no product/build/deployment change. Prior515tests/typecheck/build source-identical historical scope.20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged; master incomplete. Next:Selection/Snap/Cancel/observable failure branches; external/nativeDWG/Save/license/DB/production/install gates stay open.


## Selection/Snap/Cancel checkpoint - 2026-11-22

[Report](SELECTION-SNAP-CANCEL-2026-11-22.md). Bounded native window/crossing1vs2, empty/idleEscape, Endpoint unmatched refusal/exact10,20, settings draftEscape, BOGUS generic refusal,1000001 coordinate refusal/recovery, activeUndo, LINE-to-Circle switch and layered Move previewEscape accepted. Seeded colorRedo/Undo preserves LINE10,20->50,20/styles; final4clean/0selected/CUT/504%/Select/emptycommand/Advancedclosed/Redo.39observations/36returnedinputs/0errors/79images41contents. Source373/native29/protected551/served46/prior265 pins preserved; no product/config/build/deployment change. Historical515tests/typecheck/build source-identical, not rerun. Shift/hover/liveoverlay/mid-dragCancel/exactIDs/radius boundaries remain unaccepted;20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged, master incomplete. Next:async file/session staleOpen and observable failure/revision branches. NativeDWG/Save/license/DB/production/install/external gates remain open; user no externalCAD,localRust exists.


## File/session async checkpoint - 2026-11-22

[Report](FILE-SESSION-ASYNC-2026-11-22.md) | [Plan](../../plan-mini-cad-file-session-async.md).47PASS/4files (21new acceptance/26maintained); native hash-conflict refusal, malformed framing refusal, valid retryEscape and seeded colorRedoUndo retain4clean/0selected/CUT/Select/504%/emptycommand/Redo.25observations/20returnedinputs/0errors/62images/35contents.373source/370prior/46served pins preserved; native29/protected551/R42/HEAD/index retained. No product/config/build/deployment change. Controlled native race and export fault/newer-revision close remain NOT_RUN;20PASS/10NOT_RUN/all46fullcontractsNOT_RUN, master incomplete. Next:remaining observable Curves/Transforms/Layers native branches; existing held-input/hover/viewport and external gates stay open.


## Native Curves/Transforms/Layers branches checkpoint - 2026-11-22

[Report](NATIVE-BRANCHES-2026-11-22.md) | [Plan](../../plan-mini-cad-native-branches.md). Bounded native Circle2P lower-bound refusal/recovery with exact R0.000001/UUID history, Rotate0/360 no-op/-90 non-origin, Scale-1 refusal, arbitrary/reversed keep-source Mirror, four-field Match/history/source-in-destination refusal and isolate/replace/restore/eligible-only ALL accepted.126observations/105attempts/104returned/1popup-targeterror/221images117contents. Original seeded colorRedoUndo and4clean/0selected/CUT/504%/Select/emptycommand/Advancedclosed/Redo retained.373source/468prior/46served pins plus native29/protected551/R42/HEAD/index preserved. No product/test/config/build/deployment change; prior tests/build historical. Selection pruning/OffFreezeLock combinations/keyboard-focus Undo remain unaccepted;20PASS/10NOT_RUN/all46fullcontractsNOT_RUN/master incomplete. Next:bounded layer eligibility/pruning/flag combinations; held-input/hover/viewport/nativeasync and externalDWG/Save/license/DB/production/install gates stay open.


## Native layer eligibility checkpoint - 2026-11-22

[Report](LAYER-ELIGIBILITY-2026-11-22.md) | [Plan](../../plan-mini-cad-layer-eligibility.md). Bounded native Off/Freeze selection pruning, independent Off+Freeze/thaw/On flags, eligible-only ALL, current-layer guards, locked LINE inspection and mixed Properties/Move atomic refusal accepted.78 observations/67 attempts/63 returned/4 input errors/147 images. Copy restored clean and closed; original seeded color Redo/Undo and4clean/0selected/CUT/504%/Select/emptycommand/Advancedclosed/Redo retained.373source/715prior/46served pins plus native29/protected551/R42/HEAD/index preserved. No product/test/config/build/deployment change; tests/build historical.20 PASS / 10 NOT_RUN; all46 full contracts NOT_RUN; master incomplete. Next:keyboard-focus Undo/Redo and remaining local selection/snap/cancel branches. Held-input/hover/pan/DPI/controlled native async-export faults and nativeDWG/Save/license/DB/production/install gates remain open.
