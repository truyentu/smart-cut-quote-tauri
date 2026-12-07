## 2026-11-23 — Native Curves/Transforms/Layers evidence reconciled

[Current report](results/mini-cad-mvp/NATIVE-CURVES-TRANSFORMS-LAYERS-2026-11-23.md). The requested supported AC1021/mm/WCS XY DXF branches have native evidence: ARC/CIRCLE geometry/history (retained creation runs), Rotate/Scale/Mirror before-after and invalid guards, layer flags, rename/style Undo/Redo, eligible empty-layer deletion (retained native run), and styled Export/reopen. Fresh verification: **11 files / 175 tests PASS, exit0; 9 independent disk-readback groups PASS**. Source hash unchanged. Evidence: `debug_output/cad-mvp/native-ctl-recheck-20261123/` (49 observations). No product source or license change.

**Supported listed branches PASS; complete frozen native contracts PARTIAL.** Native opaque graph identity, broader native context/eligibility/tolerance combinations and external DWG/AUDIT / production signing/clean-machine gates remain unaccepted. Historical aggregate counts are unchanged. Active styled export is clean7 entities/1selected; two dirty in-memory tabs retained. Older contradictory NOT_RUN statements below retain historical scope.

# Mini CAD completion implementation plan

> Execute inline with `executing-plans`, TDD and verification-before-completion. No agents, automatic staging, commits or destructive cleanup. User authorized planning and sequential execution on 2026-11-22.

**Goal:** Complete the remaining approved Mini CAD workflows, preserve source files, and collect enough evidence to distinguish a usable DXF release from the separately gated native DWG release.

**Architecture:** Retain the React/Konva editor and immutable document/history Maps. Add document ownership around the existing store; only the active document is attached to the shared editor. Keep DXF-copy persistence separate from native DWG preservation and Save. Do not broaden admission to opaque records merely to pass acceptance.

**Tech stack:** React 19, TypeScript, Zustand, Konva, Vitest/Testing Library, Tauri/Rust, existing isolated native harness.

## Baseline and scope

- Authority: `APPROVALS.md`; CAD-FILE-SESSION B02 and the seven approved editing scopes. Historical PROPOSED labels inside frozen specs do not revoke registry approval.
- Starting checkpoint: advanced Layers/Properties, 433 automated tests/34 files previously passing; original matrix 10 PASS/20 NOT_RUN; 46 complete function contracts NOT_RUN. These are historical observations until rerun.
- Native checkpoint: `d694e51ff33e9fc8f19c6af00bd8b2ad194908ec`, `.worktrees/cad-p0`, independent preservation/corpus/regeneration and Save gates BLOCKED.
- Retain the dirty working tree, frozen approvals, fixtures, shared core, native vendor/security/license files. The existing runnable Mini CAD is mostly untracked; a clean worktree would omit it. Use a new task branch in this working directory, record source hashes and work without staging. Leave the separate native worktree intact.
- Deferred design ideas (Text/Dimension/Hatch/Block/Fillet/Chamfer/Array/Stretch) are outside this completion request until their functional scope is approved.

## Execution order and completion criteria

### 1. File/session ownership and tabs

Files: `smart-cut-quote/src/components/mini-cad/workspaceSession.ts`, `useCadFiles.ts`, `CadFileDialogs.tsx`, new `CadTabs.tsx`/`CadCloseDialog.tsx`; `smart-cut-quote/src/pages/MiniCad.tsx`, `MiniCad.css`; tests `workspaceTabs.test.tsx`, `dxfOpenFlow.test.tsx`, `workspace.test.tsx`.

- [x] Record baseline hashes and run the existing Mini CAD suite before implementation.
- [x] RED: create drawing A, commit geometry/selection/camera/layer changes, New B, commit a different history; switching A/B restores exact Map/history/camera/selection and independent settings.
- [x] GREEN: document records own controller, editor snapshot, source/baseline/export/quote context. New creates a tab; normal Open publishes a new tab after explicit inventory confirmation. Reuse only a pristine untouched initial scratch tab.
- [x] RED/GREEN: switching cancels uncommitted tool/Properties/Modify previews, preserves committed history and isolation view state, never applies a preview to another document.
- [x] RED/GREEN: close clean target directly; dirty target Cancel retains all state, Discard closes only that target. Closing final tab creates one clean scratch. Save stays gated until the verified persistence path in phase 2/5 can support the relevant profile; do not relabel Export as native Save.
- [x] RED/GREEN: delayed picker/read/confirm results are bound to document identity plus revision, including A→B→A; invalid/canceled/stale requests cannot publish.
- [x] Verify focused tests, complete Mini CAD suite, `tsc --noEmit`, `vite build`; review changes inline and correct regressions.
- [x] Native UI: New, independent tabs/history/camera/selection, dirty close Cancel and Export-copy-close, clean close, canceled/rejected Open and actual styled ARC export/reopen.
- [x] Native UI explicit Discard on disposable tab B; A precision, clean state and Redo retained (precision checkpoint).
- [ ] Native UI remaining: injected export failure/newer-revision close; automated regressions pass, full native cases remain open.

### 2. DXF persistence and export failure branches

Files: `dxfDocument.ts`, `dxfFileSession.ts`, `layerDocument.ts`, `useCadFiles.ts`, `cad_part_file.rs` and their tests. Keep quote conversion separately constrained by its geometry contract.

- [x] Add analytical ARC read/write/reopen tests (CCW start/end, wrap, unchanged raw records, invalid radius/OCS/Z rejection), then extend the qualified DXF schema only for those demonstrated cases.
- [x] Add a document-aware layer/style codec: multiple named layers, stable membership, on/frozen/locked flags, supported linetypes/colors/weights, ByLayer versus explicit fields, current/defaults policy. Round-trip tests compare raw and effective styles; reject unsupported resources before I/O.
- [x] Add export cancel/create collision/write/readback/verify/publish/source-conflict tests. A failed export leaves source path, baseline, dirty state, history and tab ownership unchanged.
- [x] Use create-only managed copies or explicit verified destination policy; never overwrite the immutable opened source. Reopen the actual output and compare geometry/resources.
- [x] Verify Rust create-only collision/concurrency behavior and frontend tests; native export/reopen acceptance on disposable fixtures only.

### 3. Complete editing acceptance

Files: `mini-cad-mvp-acceptance-matrix.json/.md`, `docs/results/mini-cad-mvp/`, `debug_output/cad-mvp/`; touch product modules only for observed defects.

- [x] Per-tab Ortho/Polar90/GridSnap, guarded shortcuts, stationary-pointer coordinates and explicit unmatched override refusal; actual settings Apply/Cancel/reopen and four-step history accepted. [Precision report](results/mini-cad-mvp/PRECISION-MODES-2026-11-22.md): 495/495 tests, typecheck/build exit0; MVP-SNAP-02 bounded PASS.
- [ ] Finish10remaining original cases. Inventory, point-input, source-loaded layers, Delete/Copy/history identity, layout lifecycle and eligibility accepted within bounded scratch/DXF profiles:20PASS/10NOT_RUN;46fullcontractsNOT_RUN. Heldinput/clientDPI/compact/pan/hover/fault/interleaving and broader editing branches remain open.
- [ ] Cover previously automated-only Curves/Transforms/Layers branches through the native app where observable. Use model tests for opaque IDs and compare all vertices/styles instead of claiming UI exposes them.
- [ ] For each observed defect: capture failing behavior, write regression, apply focused correction, rerun relevant automated and native checks.
- [ ] Record PASS only when that case's actual acceptance criteria and evidence are satisfied. Retain NOT_RUN/BLOCKED with concrete missing evidence otherwise; bounded evidence does not imply all 46 full contracts pass.

### 4. Native DWG preservation and document graph

Files: read main `docs/plan-mini-cad-p0-native-dwg.md` and `.worktrees/cad-p0/docs/results/mini-cad-p0/CP2-R42.md` plus existing harness before any mutation. No native-worktree `docs/PROJECT_STATUS.md` is present.

- [x] Reconcile checkpoint with preservation/private dependencies/dimension regeneration and the six corpus groups; identify exact missing specimens/evaluator availability.
- [x] Rerun bounded existing local diagnostics/regressions:378nativeRust/122Python PASS in completion evidence; no native source/report changes. These do not complete preservation/corpus admission.
- [ ] Complete remaining preservation/corpus evidence using required external specimens/evaluators; no frozen policy/vendor/license/security changes.
- [ ] Where external CAD/AUDIT or proprietary specimens are required, record executable handoff instructions, hashes and expected evidence; continue independent work while retaining BLOCKED status.
- [ ] Only after preservation admission passes, implement loaded document transactions, identity/history memory and saved-revision ownership; bridge the native document graph to Tauri/React without lossy projected rewrites.

### 5. Save/Save As and close-after-save

Dependencies: qualified persistence from phase 2 for DXF; native admission/loaded history from phase 4 for DWG.

- [ ] Capture immutable document ID/revision R; stage, sync, reread and verify before publish/replace. Exercise cancellation, existing target, write failure, verification failure, publication failure and retained recovery artifacts on disposable targets.
- [ ] Mark Saved/path only after successful verified publish for the same document and revision; R+1 stays dirty and remains open. Save As cancel/error retains old path/dirty state.
- [ ] Wire dirty close Save/Discard/Cancel; failed/canceled/stale Save cannot close. Preserve source-file policy and distinguish working copy ownership from original input.
- [ ] Verify restart/reopen output and independent native CAD/AUDIT for the native profile. Do not enable production DWG Save while its gate is BLOCKED.

### 6. SmartCut integration and release

Files: existing quote bridges/Edit target/NewPart flow, Part Library/FileList UI, Tauri packaging config and release evidence.

- [x] Review/rerun maintained NewPart/Library/quote/EditApply regressions: non-default settings,no duplicates,stale/disk/idempotency guards; actual bridges/stores with mockI/O/DB limits documented.
- [x] Verify ARC/otherlayer conversion refuses before outputI/O: maintained validation and three extra bridge/store probes; no silent flattening.
- [x] Product tests/typecheck/plain build/native checks,packaging review,development snapshot/ZIP and clean-machine checklist recorded. Fullproduct retains28known DB-init failures; two-worker run had one additional quote-wait failure.
- [ ] Actual native non-default quote/Library/Apply/database readback and fault/restart acceptance; selected persistence needs existing license service.
- [ ] Supported standalone Tauri production build/package and clean-machine install. Localhost snapshot does not satisfy this gate; retain targets/provide adequate disk headroom.
- [x] Bounded local standalone debug asset probe: supported CLI build and native embedded tauri.localhost startup/MiniCAD/DXF Open/LINE/UndoRedo, with source/old sessions preserved. This does not close production/package/clean-machine gates. [Report](results/mini-cad-mvp/STANDALONE-2026-11-22.md).
- [ ] Independent reopen/AUDIT and clean-machine install verification remain external evidence gates until actually run.

## Commands and evidence

Frontend cwd: `smart-cut-quote`.

```powershell
npm test -- src/components/mini-cad
npm exec tsc -- --noEmit
npm exec vite -- build
```

Use focused file paths during RED/GREEN. Capture command, exit code and full logs under `debug_output/cad-mvp/completion-20261122/`. Rust checks use installed toolchain and existing lockfile/offline settings; inspect the actual crate's supported invocation before running. Do not install dependencies implicitly.

After every slice update this checklist and prepend a concise checkpoint to `PROJECT_STATUS.md`. Keep historical records intact. Work continues sequentially without asking to proceed between authorized tasks. Completion means all required checks/evidence exist; a blocked external gate is reported as incomplete, never marked done for convenience.

## Execution checkpoint ? 2026-11-22

[Report](results/mini-cad-mvp/COMPLETION-2026-11-22.md) ? [Remaining gates](results/mini-cad-mvp/COMPLETION-NATIVE-GATES-2026-11-22.md). Phases 1?2 implemented and verified within the managed-copy DXF profile; full native Discard/fault/revision acceptance and selected destination remain open. Mini CAD480/480 in40files, TypeScript/plain frontend build exit0, 346 source pins. Whole product627PASS/28FAIL (known21duplicate+7edit-cost baseline failures). Native UI73observations, actual ARC R10?R15 export/reopen with layer/style, source/error hashes unchanged. MVP11PASS/19NOT_RUN;46fullcontractsNOT_RUN.

Environment correction: initial PATH/default-user Rust lookup was incomplete. Existing sibling ../.tools has Rust/Cargo1.100.0; wrapper and six actual-disk backend copy tests work. User has no additional external CAD machine. Independent native CAD/corpus/regeneration gates still block DWG loaded editing/production Save; toolchain absence does not block local backend/build work. No installations.

Next local slice: finish remaining precision modes/selection/lifecycle acceptance, selected create-only DXF destination and native fault/revision acceptance; then SmartCut/release validation. Keep full native gates intact. Master objective remains incomplete.

## Selected destination checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/DXF-DESTINATION-2026-11-22.md). Selected create-only backend/picker implemented and automated verified;507tests/typecheck/frontend build,12Rust helper tests,offline Cargo check/build pass. Actual picker Cancel, real selected-command license error and dirty-close retention verified. Successful new selected output/reopen and existing-target UI acceptance blocked by existing license service network error; no guard/config changes. Continue selection/lifecycle/eligibility and SmartCut/release local checks. Full native DWG/Save gates and12PASS/18NOT_RUN remain unchanged.

## Final local checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/FINAL-LOCAL-2026-11-22.md). No product source change;372source/29native build pins retained.121native observations/111uniquely named images; eleven inventory rejections promote onlyMVP-INVENTORY-01:13PASS/17NOT_RUN,46fullcontractsNOT_RUN. Locked/mixed selection,Off/Freeze/ALL,Properties/zoom/maximize/restore/MoveUndoRedo observed within stated limits. Wholeproduct654PASS/28knownFAIL(serial),653PASS/29FAIL(two workers); isolatedquote8PASS;15extra evidence probesPASS. Development review ZIP/manifest verified,not standalone/installed. Remaining original cases,actual DB/selected output,fault/R+1,standalone/cleanmachine and nativeDWG preservation/Save stay open. User has no external CAD; Rust exists. No license/security workaround,staging/commit/install/deletion. Master objective incomplete.

## Point-input checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/INPUT-FINAL-2026-11-22.md): actual absolute10,20,relative15,18,polar10,30; NaN/range/overflow/malformed refusal removes stalepreview; corrected typedpolar wins over clicked sourceendpoint50,20. Properties/history inspected; finaloneUndo clean.34observations/32actions/24images;source/executable/input/previousreview preserved,no product changes or extra automated reruns. MVP-INPUT-01 boundedPASS ->14PASS/16NOT_RUN;46fullcontracts/master incomplete. Continue remaining acceptance where tools/prerequisites permit; no nativeDWG/Save/standalone gate promotion.

## Source-loaded layer checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/SOURCE-LAYERS-2026-11-22.md): Off/Freeze/Lock/ByBlock qualified inputs pass four actual writer/reopen probes and native Open/inspection. Hidden data retained, ALL excludes Off/Freeze, locked Move+Copy refuse, rawByBlock explicitly unresolved.49observations/41actions/36images; original clean/CUT/635%/Redo restored. No product changes or file writes. MVP-INVENTORY-02 boundedPASS →15PASS/15NOT_RUN;46fullcontracts and release/native gates remain open. Continue remaining acceptance; no externalCAD available.

## Selection/Delete checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/SELECTION-DELETE-2026-11-22.md): actual focus defect corrected with RED/GREEN real-canvas regression;509MiniCAD/42files,typecheck/plain build passed. Corrected native LTR/RTL, input protection, canvas+toolbar batch Delete/Undo/Redo and pointprompt focus passed within observed scope.66observations/56actions/54images; original source/Redo retained in old instance, corrected clean instance retained separately. Two product files changed; no persistence/backend/license changes.15PASS/15NOT_RUN and46fullcontracts unchanged; heldoverlay/nativeopaqueidentity and native/release gates remain open. Historical review ZIP predates this correction.

## Local identity checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/NATIVE-IDENTITY-2026-11-22.md): actual full accessible editor IDs, exact restored geometry/raw styles and two Copy placements with stable UUIDs on Redo resolve MVP-DELETE-01/MVP-COPY-01.17PASS/13NOT_RUN,46fullcontractsNOT_RUN.69observations/44actions/40images; source/build pins unchanged,prior509MiniCAD/typecheck/build cited within identical scope. Original and corrected clean sessions retained. Continue remaining native editing/lifecycle/history; native DWG/Save/license/release gates remain open.

## History and layout checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/HISTORY-IDENTITY-2026-11-22.md): five actual LINE/CIRCLE/Move/Copy/Delete transactions Undo to cleanempty then Redo same four full local UUIDs and inspected geometry/styles. Properties hide/show and maximize/restore with UndoRedo accepted. MVP-HISTORY-01/MVP-LIFECYCLE-01 boundedPASS:19PASS/11NOT_RUN,46fullcontractsNOT_RUN.129observations/91attempts/89observed/49images45contents; two retained automation errors recovered. Scratch closedclean/source sessions retained. Product/source/build pins unchanged; nativeDWG/Save/license/release gates remain open. Continue remaining observable approved branches.

## ARC Properties checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/ARC-PROPERTIES-2026-11-22.md): actual dxf:16 center105,65/R10 ->115,75/R15 Preview/Apply/UndoRedo retains local identity/raw style/native angles.30observations/15attempts/14observed/13images; pins unchanged.19PASS/11NOT_RUN/all46fullcontractsNOT_RUN. Continue native ARC/straightPOLYLINE Transform branches; external persistence/DWG/release gates remain open.

## ARC and straight Polyline Transform checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/CURVED-TRANSFORM-2026-11-22.md): actual Rotate90/Scale2/Mirrorverticalx105retainsoriginals Preview/Apply/UndoRedo; full localIDs/ARCgeometry/style/Polylinefirst-count-closed inspected. Allvertices supplementactualfixture3PASS modelprobes.89observations/60actions/31images30contents; source/build pins unchanged.19PASS/11NOT_RUN/all46fullcontractsNOT_RUN. Continue remaining locally observable Layers/eligibility; persistence/DWG/release external gates stay open.

## Match and layer-view checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/MATCH-VIEW-2026-11-22.md): all-four-field Match Preview/invalidation/Apply/UndoRedo preserves inspected local identity/geometry; combined/replacement/single masks/Restore leave source/history unchanged.59observations/38attempts/37observed/30images; source/build pins unchanged.19PASS/11NOT_RUN/all46fullcontractsNOT_RUN. Continue remaining observable branches; nativeDWG/Save/selectedpublication/DB/standalone gates stay open.

## Eligibility checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/ELIGIBILITY-2026-11-22.md): actual mixed lockedLINE/CIRCLE Move/Copy/Delete/RotatePreview/Properties refusals preserve seededRedo; finalIDs/geometry/styles retained.109maintained guards+7actualfixture probesPASS. MVP-ELIGIBILITY-01 boundedPASS ->20PASS/10NOT_RUN;all46fullcontractsNOT_RUN.56observations/35attempts/33observed/32images. No product/build/deployment change. Remaining original cases and nativeDWG/Save/selectedpublication/DB/standalone gates stay open.

## Standalone debug checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/STANDALONE-2026-11-22.md): supported offline CLI debug/no-bundle build and native embedded tauri.localhost startup/menu/MiniCAD/qualifiedDXF Open/typedLINE UndoRedo accepted. First absolute-path probe runtime failure retained; relative probe-only path corrected.29observations/17observedactions/19images18contents; source pins/old sessions/1420 retained. Production prerequisites absent, License blocked, no installers/signing/clean-machine or independentCAD proof.20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged. Master incomplete.


## Debug bundle inspection checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/DEBUG-BUNDLE-2026-11-22.md). Cached-tool debug NSIS/MSI exit0; both unsigned, neither installed. MSI actual payload hashes match, converter runtime paths FAIL (_up_/_up_/binaries versus binaries); intentional RED retained. NSIS script confirms defect, compressed payload unextracted. Marker-only app changes retained and original EXE restored exactly. No product change or gate promotion. Next: packaging resource-map fix and isolated payload verification.20PASS/10NOT_RUN/all46fullcontractsNOT_RUN; nativeDWG/Save/license/DB/production/install gates remain open.


## Resource mapping fix checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/RESOURCE-MAPPING-2026-11-22.md). Explicit config resource map fixes converter installed paths. Fresh isolated unsigned debug NSIS/MSI exit0; actual MSI unchanged assertion RED1->GREEN0, exactfour payload paths/hashes match. NSIS script correct; payload unextracted. Earlier failed packages/EXEs/source/core/security/license preserved. This resolves the local packaging-path defect only; no fresh Rust/production build, install/runtime or external gate acceptance.20PASS/10NOT_RUN/all46fullcontractsNOT_RUN; remaining manual/license/DB/production/nativeDWG/Save gates open.


## Curve creation checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/CURVE-CREATION-2026-11-22.md). Actual scratch ARC CW270/CIRCLE2P relative-polar/CIRCLE3P analytic Preview/commit/Properties; invalid/Back/Cancel/activeUndo and threeUndoRedo preserve full localUUIDs/geometry. Scratch closedclean,source sessions retained.80observations/69actions/32images31contents; no product/config/build change. CCW/reorder/numericalbroaderpermutations remain open;20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged. Remainingmanual/license/DB/production/install/nativeDWG/Save gates incomplete.


## Curve direction and limits checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/CURVE-DIRECTION-LIMITS-2026-11-22.md). Native scratch ARC CCW270 / reorderedCircle3P / Circle2P radius-coordinate refusals, Back and R1000000 geometry accepted; threeUndoRedo preserves localUUIDs/styles/geometry; clean scratch closed/source restored.60observations/59inputs/29images26contents; source/config/build unchanged. Zoom to fit for validR1000000 stops at10% with no visible curve: observed issue remains open, next focused RED/GREEN viewport task.20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged; lower-threshold/broaderpermutations/manual/license/DB/production/install/nativeDWG/Save gates incomplete.

Next active plan: [large-geometry Fit](plan-mini-cad-large-geometry-fit.md), [root cause/design](spec-mini-cad-large-geometry-fit.md). Correct MiniCAD-owned camera/zoom display/wheel consistently; retain shared core. Plan prepared; implementation and native GREEN remain pending.


## Large-geometry Fit checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/LARGE-GEOMETRY-FIT-2026-11-22.md). Supersedes the earlier pendingFit note:localMiniCAD camera/wheel/fractionalpercentage correction;RED4fail->focused18PASS/full515PASS/typecheck/build0. Newnative329284:C2P R1000000wholecircleFit0.0191%,wheel0.021%/0.0189%,stablelocalUUID/geometry/stylesUndoRedo,clean scratchclosed;four-typeDXF normalFit506%/4clean.33observations/31attempts/29returned/2cachedindexerrors/39images. Current373pins+beforeexceptions/oldassets/evidence/source/native/protected checked;2assetsadded/43retained,temporaryroute restored. Matrix20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged. Remainingmanual/DPI/heldinput/hover/fault/broadnumeric/license/DB/production/install/nativeDWG/Save gates incomplete. Masteractive.


## Compact viewport checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/VIEWPORT-COMPACT-2026-11-22.md). Bounded747×932 native Fit/wheel/picking/Properties scroll-toggle/LINE preview-cancel accepted; same seeded LINE color Redo/Undo preserves geometry and clean source.39observations/36attempts/34returned/2errors/49images40contents. Exact1073×932 restore failed (incidental357px), recovered maximized1080×1880; pan/DPI/very-narrow layout remain unaccepted. Source373/native29/protected551/served46/prior188 pins preserved; no product/build/deployment change. Prior515tests/typecheck/build source-identical historical scope.20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged; master incomplete. Next:Selection/Snap/Cancel/observable failure branches; external/nativeDWG/Save/license/DB/production/install gates stay open.


## Selection/Snap/Cancel checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/SELECTION-SNAP-CANCEL-2026-11-22.md). Bounded native window/crossing1vs2, empty/idleEscape, Endpoint unmatched refusal/exact10,20, settings draftEscape, BOGUS generic refusal,1000001 coordinate refusal/recovery, activeUndo, LINE-to-Circle switch and layered Move previewEscape accepted. Seeded colorRedo/Undo preserves LINE10,20->50,20/styles; final4clean/0selected/CUT/504%/Select/emptycommand/Advancedclosed/Redo.39observations/36returnedinputs/0errors/79images41contents. Source373/native29/protected551/served46/prior265 pins preserved; no product/config/build/deployment change. Historical515tests/typecheck/build source-identical, not rerun. Shift/hover/liveoverlay/mid-dragCancel/exactIDs/radius boundaries remain unaccepted;20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged, master incomplete. Next:async file/session staleOpen and observable failure/revision branches. NativeDWG/Save/license/DB/production/install/external gates remain open; user no externalCAD,localRust exists.


## File/session async checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/FILE-SESSION-ASYNC-2026-11-22.md) | [Plan](plan-mini-cad-file-session-async.md).47PASS/4files (21new acceptance/26maintained); native hash-conflict refusal, malformed framing refusal, valid retryEscape and seeded colorRedoUndo retain4clean/0selected/CUT/Select/504%/emptycommand/Redo.25observations/20returnedinputs/0errors/62images/35contents.373source/370prior/46served pins preserved; native29/protected551/R42/HEAD/index retained. No product/config/build/deployment change. Controlled native race and export fault/newer-revision close remain NOT_RUN;20PASS/10NOT_RUN/all46fullcontractsNOT_RUN, master incomplete. Next:remaining observable Curves/Transforms/Layers native branches; existing held-input/hover/viewport and external gates stay open.


## Native Curves/Transforms/Layers branches checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/NATIVE-BRANCHES-2026-11-22.md) | [Plan](plan-mini-cad-native-branches.md). Bounded native Circle2P lower-bound refusal/recovery with exact R0.000001/UUID history, Rotate0/360 no-op/-90 non-origin, Scale-1 refusal, arbitrary/reversed keep-source Mirror, four-field Match/history/source-in-destination refusal and isolate/replace/restore/eligible-only ALL accepted.126observations/105attempts/104returned/1popup-targeterror/221images117contents. Original seeded colorRedoUndo and4clean/0selected/CUT/504%/Select/emptycommand/Advancedclosed/Redo retained.373source/468prior/46served pins plus native29/protected551/R42/HEAD/index preserved. No product/test/config/build/deployment change; prior tests/build historical. Selection pruning/OffFreezeLock combinations/keyboard-focus Undo remain unaccepted;20PASS/10NOT_RUN/all46fullcontractsNOT_RUN/master incomplete. Next:bounded layer eligibility/pruning/flag combinations; held-input/hover/viewport/nativeasync and externalDWG/Save/license/DB/production/install gates stay open.


## Native layer eligibility checkpoint - 2026-11-22

[Report](results/mini-cad-mvp/LAYER-ELIGIBILITY-2026-11-22.md) | [Plan](plan-mini-cad-layer-eligibility.md). Bounded native Off/Freeze selection pruning, independent Off+Freeze/thaw/On flags, eligible-only ALL, current-layer guards, locked LINE inspection and mixed Properties/Move atomic refusal accepted.78 observations/67 attempts/63 returned/4 input errors/147 images. Copy restored clean and closed; original seeded color Redo/Undo and4clean/0selected/CUT/504%/Select/emptycommand/Advancedclosed/Redo retained.373source/715prior/46served pins plus native29/protected551/R42/HEAD/index preserved. No product/test/config/build/deployment change; tests/build historical.20 PASS / 10 NOT_RUN; all46 full contracts NOT_RUN; master incomplete. Next:keyboard-focus Undo/Redo and remaining local selection/snap/cancel branches. Held-input/hover/pan/DPI/controlled native async-export faults and nativeDWG/Save/license/DB/production/install gates remain open.


## Inline final-finish verification - 2026-11-22

Active sequential checklist: [final-finish plan](superpowers/plans/2026-11-22-mini-cad-final-finish.md). Fresh 515 MiniCAD, 47 isolated File/session, 12 backend, 378 native Rust and 122 Python PASS; typecheck/plain build exit 0. Native Center override consumption/cancel observed, picker publication unverified. Source/config/spec/fixture pins unchanged. See [results](results/mini-cad-mvp/FINAL-FINISH-2026-11-22.md) and [remaining gates](results/mini-cad-mvp/COMPLETION-GATES-2026-11-22.md). Matrix 20 PASS/10 NOT_RUN; 46 full contracts NOT_RUN. Master incomplete.
