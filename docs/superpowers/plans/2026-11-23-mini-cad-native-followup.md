# MiniCAD Native Follow-up Acceptance Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to execute this plan task-by-task with verification checkpoints. Steps use checkbox syntax for tracking.

**Goal:** Close the remaining locally observable MiniCAD acceptance gaps for Selection/Snap input, native async/restart behavior, and the full Curves/Transforms/Layers contract without overstating unsupported Computer Use or external CAD evidence.

**Architecture:** Keep the existing React/Konva/Zustand session model, immutable document snapshots, revision-bound async ownership, and managed DXF profile. Native observations will be captured only from a freshly selected Computer Use target and a disposable fixture. Model tests may prove invariants, but native promotion requires an observed input, a postcondition, and a preserved source/readback record in the same run.

**Tech Stack:** React 19, TypeScript 5.8, Vitest 4.1.1, Tauri 2, Rust commands already present, official Computer Use Windows target, PowerShell, portable Git.

---

## Current execution checkpoint - 2026-11-23 native tail

The three specifically requested native acceptance gaps are complete. Detailed task checklists below retain the original broader scope; this checkpoint is the current status for these branches.

- [x] Native Scale factor 0 and negative -2: refusal, Apply disabled, positive factor 2 preview control, preview invalidation and Cancel with clean geometry/history.
- [x] Native empty-layer delete: Cancel, Confirm, Undo and Redo; reserved layer 0 refusal; entities and current layer preserved.
- [x] Native styled DXF export/reopen: layer rename/color, current layer, membership, raw ByLayer/explicit styles, Dashed/0.50 mm, geometry and entity handles verified.
- [x] Focused verification: 6 files / 120 tests PASS, exit 0; independent DXF disk comparison PASS; source preserved.

Acceptance report: [NATIVE-TAIL-ACCEPTANCE-2026-11-23](../../results/mini-cad-mvp/NATIVE-TAIL-ACCEPTANCE-2026-11-23.md). Evidence: `debug_output/cad-mvp/native-tail-20261123-045809/`. Source code was not changed. Held Shift, hover/live snap, pan/DPI, native deferred fault injection and other full-contract/external gates remain open; this checkpoint does not promote those cases.

## Scope and evidence rules

This is one execution plan with three independently gated workstreams. A workstream can finish as PASS, PARTIAL, NOT_RUN, or BLOCKED without changing the result of the others.

- PASS requires a fresh action log, before/after observation, source or geometry readback, and a current focused test result where code is involved.
- NOT_RUN is required when held-key input, pointer geometry, hover capture, DPI control, or fault injection is unavailable. Record the exact unavailable capability and do not infer success from a screenshot.
- BLOCKED is reserved for an external dependency such as AutoCAD/BricsCAD/AUDIT, a signer, a clean machine, or a license service that is not provisioned.
- Do not change license guards, introduce a production fault-injection hook, use an old window handle, overwrite a source fixture, delete files, clean caches, stage, commit, reset, or force checkout.
- Exact opaque entity identity is promoted only when the native UI exposes it and it is inspected in the same session. Otherwise label the result model evidence.

## Task 0: Baseline and fresh target selection

**Files:**
- Read: `docs/PROJECT_STATUS.md`
- Read: `docs/superpowers/plans/2026-11-22-mini-cad-final-finish.md`
- Read: `docs/results/mini-cad-mvp/COMPLETION-GATES-2026-11-22.md`
- Create: `debug_output/cad-mvp/native-followup-20261123/`
- Create: `docs/results/mini-cad-mvp/NATIVE-FOLLOWUP-2026-11-23.md`

- [ ] **Step 1: Record source and fixture pins.**

Run from `smart-cut-quote-tauri`:

```powershell
$git = 'C:\Users\Kamira\.agents\tools\git\cmd\git.exe'
& $git status --short --branch | Out-File debug_output/cad-mvp/native-followup-20261123/git-status.txt
Get-FileHash smart-cut-quote/src/components/mini-cad/MiniCadCanvas.tsx,
  smart-cut-quote/src/components/mini-cad/session.ts,
  smart-cut-quote/src/components/mini-cad/pointerSelection.ts,
  smart-cut-quote/src/components/mini-cad/pointSnap.ts,
  smart-cut-quote/src/components/mini-cad/curveGeometry.ts,
  smart-cut-quote/src/components/mini-cad/transformGeometry.ts,
  smart-cut-quote/src/components/mini-cad/layerDocument.ts -Algorithm SHA256 |
  ConvertTo-Json | Out-File debug_output/cad-mvp/native-followup-20261123/source-hashes.json
```

Expected: status and hashes are saved before any UI input. If the source is already dirty, preserve the status and do not reset it.

- [ ] **Step 2: Select a new official Computer Use target.**

Use a fresh CUA runtime and record the returned process, window ID, executable path, client bounds, DPI if exposed, and screenshot dimensions in `runtime-selection.json`:

```javascript
await cua.rewriteDocumentation();
const state = await cua.getState();
nodeRepl.write(JSON.stringify(state));
```

Bind only the newly returned SmartCut window. If no unique target is returned, write `NOT_RUN` with the inventory error and stop native input for this task.

- [ ] **Step 3: Prepare a disposable fixture copy.**

Use a qualified AC1015/mm fixture containing three visible entities: two LINE entities and one CIRCLE, with a separate four-entity source retained for restore comparison. Record SHA-256 before opening. Open the disposable copy through the product inventory flow; never overwrite the source.

- [ ] **Step 4: Run the unchanged focused baseline.**

```powershell
Set-Location smart-cut-quote
node node_modules/vitest/vitest.mjs run `
  src/components/mini-cad/__tests__/selectionSnap.test.tsx `
  src/components/mini-cad/__tests__/precisionModes.test.tsx `
  src/components/mini-cad/__tests__/precisionInput.test.tsx `
  src/components/mini-cad/__tests__/curvesRuntime.test.tsx `
  src/components/mini-cad/__tests__/transformRuntime.test.tsx `
  src/components/mini-cad/__tests__/layersRuntime.test.tsx `
  src/components/mini-cad/__tests__/advancedRuntime.test.tsx `
  --maxWorkers=1 --no-file-parallelism --reporter=verbose `
  2>&1 | Tee-Object ..\debug_output\cad-mvp\native-followup-20261123\focused-baseline.log
```

Expected: current model/runtime tests pass before native work. A failure is a RED investigation, not a reason to skip native evidence.

## Task 1: Selection, Shift-held input, hover/live snap, pan and DPI

**Files:**
- Inspect first: `smart-cut-quote/src/components/mini-cad/MiniCadCanvas.tsx`, `session.ts`, `pointerSelection.ts`, `pointSnap.ts`, `SnapSettingsDialog.tsx`, `viewportCamera.ts`
- Test only if a defect is demonstrated: `selectionSnap.test.tsx`, `precisionModes.test.tsx`, `precisionInput.test.tsx`, `curvesCanvas.test.tsx`, `advancedCanvas.test.tsx`
- Evidence: `debug_output/cad-mvp/native-followup-20261123/selection-snap/`

- [ ] **Step 1: Verify the clean starting state.**

Record entity count, selected IDs/count, current layer, active tool, command draft, snap modes, camera, dirty flag, undo/redo availability, window bounds and DPI. The required starting state is three visible entities, zero selected, Select tool, empty command, current layer `CUT`, and a clean document.

- [ ] **Step 2: Exercise Shift add/toggle/remove only through a supported held-input path.**

For each action, capture the selection count and IDs:

1. click LINE A; expect one selected;
2. hold Shift while clicking LINE B; expect two selected;
3. hold Shift while clicking LINE B again; expect one selected;
4. hold Shift while clicking LINE A; expect zero selected.

The CUA native wrapper does not promise a held mouse-key option. If the selected runtime cannot hold Shift across the click, record `NOT_RUN: held Shift cannot be represented by the available native input API` and continue with the other independent cases.

- [ ] **Step 3: Verify hover/live snap overlay during an active point prompt.**

Start a LINE or Circle 2P prompt, move the pointer over an endpoint, midpoint, and circle center, and record the overlay label/marker and candidate coordinate. Verify the overlay disappears on pointer leave or Escape and that no entity/history/dirty state changes. If pointer move or fresh geometry is unavailable, record `NOT_RUN` with the exact capture error.

- [ ] **Step 4: Verify snap override consumption and cancel reset.**

Use the existing Center override control in a point prompt. Confirm one point consumes the override exactly once, then confirm Escape and Back clear the pending override without committing geometry or history. This case may be promoted from model evidence only when the native prompt, input and postcondition are visible together.

- [ ] **Step 5: Verify pan invariants.**

Use the supported middle-button or documented pan gesture to pan away from the origin. Read back the camera before/after and select an entity after the pan. Geometry, selection semantics, snap coordinates in WCS, history and dirty state must remain unchanged by pan alone. If the runtime exposes only left-button drag and no pan gesture, record `NOT_RUN` rather than using an unapproved gesture.

- [ ] **Step 6: Verify compact/maximized and available DPI profiles.**

Record actual client bounds and DPI for each profile that the runtime exposes. Repeat one selection and one snap case at compact and maximized sizes. Do not claim a DPI result if the OS or CUA does not expose a changed DPI; record the available profile and leave unavailable variants `NOT_RUN`.

- [ ] **Step 7: Restore the fixture and run the focused regressions.**

Restore four entities, zero selection, current layer `CUT`, Select tool, empty command, Advanced Properties closed, clean source, Undo/Redo state as observed before the test. Run:

```powershell
node node_modules/vitest/vitest.mjs run `
  src/components/mini-cad/__tests__/selectionSnap.test.tsx `
  src/components/mini-cad/__tests__/precisionModes.test.tsx `
  src/components/mini-cad/__tests__/precisionInput.test.tsx `
  --maxWorkers=1 --no-file-parallelism --reporter=verbose `
  2>&1 | Tee-Object ..\debug_output\cad-mvp\native-followup-20261123\selection-focused.log
```

Expected: no regression from the native observation. Any source fix requires a RED test, the smallest patch, a focused GREEN run, typecheck and build before promotion.

## Task 2: Native async fault timing and full application restart

**Files:**
- Inspect: `smart-cut-quote/src/components/mini-cad/useCadFiles.ts`, `dxfFileSession.ts`, `workspaceSession.ts`, `CadFileDialogs.tsx`, `CadCloseDialog.tsx`
- Tests: `fileRequestOwnership.test.tsx`, `dxfFileSession.test.ts`, `dxfOpenFlow.test.tsx`, `exportClose.test.tsx`, `exportCloseUi.test.tsx`, `saveSession.test.ts`, `saveSessionUi.test.tsx`
- Evidence: `debug_output/cad-mvp/native-followup-20261123/async-restart/`

- [ ] **Step 1: Re-run the supported automated fault matrix before native attempts.**

```powershell
node node_modules/vitest/vitest.mjs run `
  src/components/mini-cad/__tests__/fileRequestOwnership.test.tsx `
  src/components/mini-cad/__tests__/dxfFileSession.test.ts `
  src/components/mini-cad/__tests__/dxfOpenFlow.test.tsx `
  src/components/mini-cad/__tests__/exportClose.test.tsx `
  src/components/mini-cad/__tests__/exportCloseUi.test.tsx `
  src/components/mini-cad/__tests__/saveSession.test.ts `
  src/components/mini-cad/__tests__/saveSessionUi.test.tsx `
  --maxWorkers=1 --no-file-parallelism --reporter=verbose `
  2>&1 | Tee-Object ..\debug_output\cad-mvp\native-followup-20261123\async-focused.log
```

Expected: automated delayed A->B->A ownership, canceled picker, malformed input, disk/write/readback failure, stale revision and dirty-close invariants remain green.

- [ ] **Step 2: Attempt native canceled-picker and malformed-file branches.**

Open a disposable copy, invoke Open, cancel the picker, and verify source path, source bytes, tab ownership, baseline, history and dirty marker are unchanged. Then select a disposable malformed fixture and verify the error is visible, the current drawing remains open, and no quote/document ownership is published. If the native picker cannot select a controlled malformed fixture, record the limitation and retain the automated evidence only.

- [ ] **Step 3: Attempt native stale-open timing only if two independent requests can be issued.**

Issue A, then B, then A using separate observable picker actions. Verify a late B result cannot replace the final A document. If the runtime serializes picker requests or does not expose deferred completion, record `NOT_RUN: no supported native deferred-request injection` and do not add a production hook.

- [ ] **Step 4: Attempt native write/read failure only through an existing supported boundary.**

Use a disposable destination with a controlled refusal already exposed by the product. Verify failure leaves the source open and unchanged. Do not alter ACLs, delete targets, fill the disk, or add a fault-injection command. If no supported refusal boundary exists, record `NOT_RUN` and cite the private `DxfIO` tests as supplementary evidence.

- [ ] **Step 5: Perform a full application restart on the same disposable profile.**

Before closing, record the source hash, managed-copy path, current revision, geometry digest, layer/style digest, dirty state and quote ownership. Close only the disposable QA process through the normal window close. Relaunch the same qualified executable/profile through the official CUA target, reopen the managed DXF, and compare geometry, layer/style, path, revision and history behavior. A restarted app must not claim native DWG preservation; this is a managed-DXF/session check.

- [ ] **Step 6: Verify restart recovery and final cleanup.**

Repeat one edit, Undo, Redo, Cancel and close operation after restart. Confirm a failed or canceled action leaves the tab open. Close only disposable copies and record final source hash. If the app cannot be relaunched with the same profile or license, mark the restart row `BLOCKED` with the exact service/runtime error.

## Task 3: Full native Curves contract

**Files:**
- Inspect/modify only after a demonstrated failure: `curveGeometry.ts`, `CurvePanel.tsx`, `session.ts`, `MiniCadCanvas.tsx`, `dxfDocument.ts`, `dxfFileSession.ts`
- Tests: `curvesRuntime.test.tsx`, `curveGeometry.test.ts`, `curvesCanvas.test.tsx`, `precisionInput.test.tsx`, `dxfArcPersistence.test.ts`
- Evidence: `debug_output/cad-mvp/native-followup-20261123/curves/`

- [ ] **Step 1: Establish native ARC/CIRCLE fixture and readback digest.**

Open a supported AC1015/mm fixture containing LINE, CIRCLE and ARC. Record center, radius, native start/end angles, layer, raw style, effective style, entity count, source hash and current history depth.

- [ ] **Step 2: Verify curve creation and lower-bound refusal.**

Exercise Circle 2P and ARC creation with valid points. Verify valid geometry is committed as one transaction, invalid radius/angle bounds are refused without changing entities or history, and Escape/Back cancels the prompt. Read back coordinates and angles; do not rely on screenshot appearance.

- [ ] **Step 3: Verify curve snap candidates.**

Check endpoint, midpoint and center candidates for ARC/CIRCLE and verify hidden/ineligible entities do not produce candidates. Record WCS coordinates and tolerance. Run the matching canvas/model tests if the native candidate is visible.

- [ ] **Step 4: Verify curve export/reopen.**

Export a disposable managed DXF, reopen it, and compare entity type, center, radius, start/end angles, layer, raw style and source hash. If the profile refuses an unsupported field, record the refusal as a PASS for the guard and do not flatten it.

- [ ] **Step 5: Verify Undo/Redo and restore.**

Undo and Redo each curve transaction and compare full entity snapshots, styles and history depth. Restore the original fixture and record a final digest.

## Task 4: Full native Transform contract

**Files:**
- Inspect/modify only after a demonstrated failure: `transformGeometry.ts`, `transformController.ts`, `TransformPanel.tsx`, `session.ts`, `workspaceSession.ts`
- Tests: `transformRuntime.test.tsx`, `transformGeometry.test.ts`, `transformCanvas.test.tsx`, `advancedRuntime.test.tsx`
- Evidence: `debug_output/cad-mvp/native-followup-20261123/transforms/`

- [ ] **Step 1: Seed a mixed LINE/CIRCLE/ARC fixture with known coordinates and styles.**

Record all vertices/centers/radii/angles, layer and raw style for every selected entity. Keep the original source hash.

- [ ] **Step 2: Verify Rotate.**

Run non-origin rotation, reversed angle input, and 0/360 no-op. Confirm preview is transient, Apply creates one transaction, and Undo/Redo restores exact geometry and styles with tolerance `1e-7` mm for coordinates and `1e-12` rad for angles.

- [ ] **Step 3: Verify Mirror.**

Run arbitrary and reversed axes. Confirm source entities are retained, mirrored geometry is exact, and locked/hidden/ineligible targets refuse atomically. Verify one transaction plus Undo/Redo.

- [ ] **Step 4: Verify Scale.**

Run positive non-unit scale and refusal for zero/negative values if that is the current contract. Confirm centers, radii, vertices, styles and layer membership. Preview Cancel must leave entities/history/dirty state unchanged.

- [ ] **Step 5: Verify transform readback and native identity limits.**

Compare full model snapshots before/after. Only report exact UUID/entity identity if the native Advanced Properties UI exposes it in this same session; otherwise label snapshot equality as model evidence.

## Task 5: Full native Layers/Properties contract

**Files:**
- Inspect/modify only after a demonstrated failure: `layerDocument.ts`, `layerController.ts`, `LayerManager.tsx`, `GeneralProperties.tsx`, `AdvancedPropertiesPanel.tsx`, `advancedProperties.ts`, `dxfStyles.ts`
- Tests: `layersRuntime.test.tsx`, `layersCanvas.test.tsx`, `layerDocument.test.ts`, `advancedRuntime.test.tsx`, `advancedProperties.test.ts`, `dxfLayerPersistence.test.ts`, `dxfArcPersistence.test.ts`
- Evidence: `debug_output/cad-mvp/native-followup-20261123/layers/`

- [ ] **Step 1: Capture layer/resource baseline.**

Record layer names, current layer, On/Freeze/Lock flags, layer color/linetype/lineweight, each entity's raw style, effective style, selection and history.

- [ ] **Step 2: Verify independent layer flag transitions.**

Toggle Off, Freeze, Lock and thaw/on in separate transactions and in combined states. Confirm visibility and selection pruning follow the contract, current-layer and reserved-layer guards refuse invalid changes, and Undo/Redo restores the full layer document.

- [ ] **Step 3: Verify Layer Manager and general Properties.**

Create, edit, make-current and delete only eligible empty layers. Stage Properties edits, verify preview does not mutate the document, Apply is one transaction, Cancel is a no-op, mixed values are explicit, and locked/hidden selections refuse atomically.

- [ ] **Step 4: Verify Advanced Properties.**

Run Isolate/Restore and Match for layer, color, linetype and lineweight. Verify the view mask does not alter persistent layer flags and Restore does not resurrect pruned selection. Verify single-object LINE/CIRCLE/ARC geometry fields and read-only ARC angles.

- [ ] **Step 5: Verify style persistence.**

Export/reopen a disposable styled DXF and compare layer table, current layer, raw styles, effective styles, entity membership and source hash. Refuse unsupported xref, ByBlock, hidden/locked or malformed resources before output I/O.

- [ ] **Step 6: Verify history and restore.**

Undo/Redo every committed layer/property transaction, compare full layer/entity snapshots, close the disposable copy, and restore the original fixture state.

## Task 6: Cross-workstream verification and release decision

**Files:**
- Create/update: `docs/results/mini-cad-mvp/NATIVE-FOLLOWUP-2026-11-23.md`
- Update: `docs/PROJECT_STATUS.md`
- Update: `docs/results/mini-cad-mvp/COMPLETION-GATES-2026-11-22.md`
- Evidence root: `debug_output/cad-mvp/native-followup-20261123/`

- [ ] **Step 1: Run all changed focused tests.**

```powershell
Set-Location smart-cut-quote
node node_modules/vitest/vitest.mjs run src/components/mini-cad --maxWorkers=1 --no-file-parallelism --reporter=verbose 2>&1 |
  Tee-Object ..\debug_output\cad-mvp\native-followup-20261123\minicad-full.log
npm exec tsc -- --noEmit 2>&1 |
  Tee-Object ..\debug_output\cad-mvp\native-followup-20261123\typecheck.log
npm run build:plain 2>&1 |
  Tee-Object ..\debug_output\cad-mvp\native-followup-20261123\build.log
```

Expected: explicit exit codes. A Vite chunk-size warning is not a failure; any test failure blocks promotion until a RED/GREEN fix or a documented external/runtime blocker is recorded.

- [ ] **Step 2: Create the final evidence ledger.**

For every row, record: case name, source/fixture hash, runtime/window/bounds/DPI, action, observed precondition, observed postcondition, readback digest, test log, and result (`PASS`, `PARTIAL`, `NOT_RUN`, or `BLOCKED`). Keep model and native evidence in separate columns.

- [ ] **Step 3: Run self-review scans.**

```powershell
$patterns = @(('TO'+'DO'),('T'+'BD'),('implement '+'later'),('fill '+'in details'),('similar '+'to Task'),('appropriate '+'error handling')); Select-String -Path docs/superpowers/plans/2026-11-23-mini-cad-native-followup.md -Pattern $patterns
& 'C:\Users\Kamira\.agents\tools\git\cmd\git.exe' diff --check -- docs/PROJECT_STATUS.md docs/results/mini-cad-mvp/COMPLETION-GATES-2026-11-22.md docs/results/mini-cad-mvp/NATIVE-FOLLOWUP-2026-11-23.md docs/superpowers/plans/2026-11-23-mini-cad-native-followup.md
```

Expected: the placeholder scan returns no lines and `diff --check` returns clean.

- [ ] **Step 4: Update the gate ledger without inflating scope.**

Promote only rows with fresh native action plus postcondition. Keep unsupported held-input, hover, pan, unavailable DPI, native fault injection, external DWG/AUDIT and production rows explicitly `NOT_RUN` or `BLOCKED`. Recalculate the local matrix count only from current evidence; do not mark the whole project finished when any required external gate remains open.

## Execution order and stop rules

1. Complete Task 0 before any native action.
2. Run Task 1 selection/snap first because it establishes whether this Computer Use runtime can represent held input, hover and pan.
3. Run Task 2 async/restart next; native fault rows may remain NOT_RUN while automated DxfIO coverage stays PASS.
4. Run Tasks 3, 4 and 5 independently. A failure in one module must not be hidden by a passing module.
5. Run Task 6 only after all evidence files exist. No source fix is allowed without RED test -> minimal patch -> focused GREEN -> full MiniCAD test -> typecheck -> build.
6. If the target disappears, the frame times out, or coordinate geometry is unavailable, stop that native branch, write the limitation, and continue only with independent model/test work.
7. No external CAD, signer, clean-machine, or license bypass is introduced by this plan.

## Completion definition

This follow-up is complete when every row in Tasks 1-5 has a current evidence status, all supported native rows have readback and history checks, unsupported rows have exact `NOT_RUN` reasons, changed tests/typecheck/build have explicit exit codes, and the gate ledger distinguishes local PASS from external BLOCKED. It does not change the native DWG or production release gates.

## 2026-11-23 bounded input/async execution checkpoint

- [x] Re-inventory licensed native window and record 26 observations.
- [x] Native additive selection and endpoint WCS10,20 after maximize/restore; Escape preserves geometry/history.
- [x] Native Open Cancel, malformed DXF refusal and source-change between inventory/confirm; prior drawing preserved.
- [x] Focused regression 10 files/103 tests PASS, exit 0; 32 audit assertions and 5 pins unchanged.
- [ ] Native held Shift, hover/live snap, middle-button pan and verified DPI profiles: unavailable in current supported input API.
- [ ] Native deferred A→B→A and post-dispatch write/readback faults: controlled native boundary required; admission hash drift does not prove them.

Report: [input/async acceptance](../../results/mini-cad-mvp/INPUT-ASYNC-ACCEPTANCE-2026-11-23.md). No broad task/full-contract promotion; master remains incomplete.

## 2026-11-23 native I/O fault execution checkpoint

- [x] Native Ctrl+S replacement sharing failure after complete staging: original target bytes, dirty revision and history preserved.
- [x] Undo/Redo after failed Save; dirty-close Save failure retains dialog/tab.
- [x] Release target lock, retry Save+close and reopen; native Circle120,80/R5 readback.
- [x] Native Export source-read sharing failure creates no output; release and retry exports identical bytes.
- [x] 7 files/44 focused tests PASS exit0;38 audit assertions,35 observations,5 unchanged source/fixture pins; both handles released.
- [ ] Deferred native completion, corrupt readback, disk-full/partial-write/crash durability remain unexecuted; sharing faults do not prove these branches.

Report: [native I/O recovery](../../results/mini-cad-mvp/NATIVE-IO-FAULT-RECOVERY-2026-11-23.md). No product changes or aggregate full-contract promotion.

## 2026-11-23 bounded native transform guard checkpoint

- [x] Locked layer0 cannot become current; current CUT_QA_STYLE retained.
- [x] Mixed locked/unlocked selection Rotate refused as a whole; no Transform transaction.
- [x] Rotate360 no-op retains existing Redo after Cancel.
- [x] Coincident-axis Mirror refused; valid preview enables Apply; editing endpoint invalidates it before re-preview refusal.
- [x] Actual Redo replays layer lock; one Undo restores clean7 entities/2 selected and retained Redo. Prior dirty source tab preserved.
- [x] Focused6 files/109 tests PASS exit0;33 observations,37 audit assertions,6 unchanged pins.
- [ ] Exact native opaque identity/full-model snapshot and broader Tasks4/5 contract rows remain unverified. No aggregate task promotion.

Report: [native transform guards](../../results/mini-cad-mvp/NATIVE-TRANSFORM-GUARDS-2026-11-23.md). No product edits, Save/export or restart in this run.

## 2026-11-23 deep input/async verification scope

Later native async checkpoint: real-disk Rust persistence **14/14 PASS** and focused stale/readback/session matrix **5 files/32 tests PASS**, exit0. Advanced native deferred completion, corrupt readback, partial-write/disk-full and crash durability stay `NOT_RUN` because the app exposes no controlled fault boundary; adding a production hook is disallowed. Report: [native async advanced](../../results/mini-cad-mvp/NATIVE-ASYNC-ADVANCED-2026-11-23.md).

Later DPI/async checkpoint: Windows Display Scale100% baseline and temporary125% profile were observed and restored to100%. Existing app was not restarted because Windows warned scaling requires close/reopen and a preserved source tab is dirty; native interaction under changed DPI remains NOT_RUN. Focused 9-file/58-test matrix PASS exit0 (including deferred component contracts); native deferred fault injection remains NOT_RUN because no deterministic native boundary exists and no production hook may be added. Report: [DPI/async recheck](../../results/mini-cad-mvp/DPI-ASYNC-RECHECK-2026-11-23.md).

Later supervised checkpoint: operator-held Shift removal1->0/repeat0->0, endpoint/midpoint hover/leave/Cancel and middle-pan at unchanged506% with post-pan LINE selection/WCS10,20->50,20 now PASS for bounded manual-assisted slices. Final clean7 entities/0 selected, Select/506%, current CUT_QA_STYLE, idle history and three unchanged DXF hashes verified. See [manual input protocol/evidence](../../results/mini-cad-mvp/NATIVE-INPUT-MANUAL-PROTOCOL-2026-11-23.md). Older blanket input-NOT_RUN statements apply only to still-unobserved contracts. Actual DPI, center/post-pan hover and broader native/async gates remain open; no aggregate promotion or product change.

Continue Tasks1/2 with test-only coverage; no product behavior or native fault hook changes.

1. Recheck official sky API and native QA state; retain unsupported Shift-held/hover/middle-drag/DPI as native NOT_RUN.
2. Exercise real MiniCadCanvas handlers in a rendering stub: live snap/leave/Escape, middle pan/release/leave, WCS selection/snap after pan, CSS-coordinate invariants at simulated DPR1/1.25/2. This is component evidence, not Konva/OS DPI acceptance. Shift contract is removal-only, as existing source/tests specify.
3. Exercise useCadFiles with deferred/rejecting IPC: canceled old read failure after newer inventory; late persistence after A-B-A or edit-Undo; corrupt returned/disk readback and readback rejection. Preserve exact document/history/source/baseline in assertions; distinguish bytes already written from receipt publication.
4. Run focused input/async regressions and full MiniCAD suite plus TypeScript if tests change; inspect evidence/pins and update report/checkpoint. No build required for test-only additions.

Completed:14 new cases PASS (2 files); full46 files/542 tests PASS exit0,342.69s; TypeScript noEmit exit0.12 audit checks and6 unchanged pins. Added inputViewportContracts.test.tsx and asyncFaultContracts.test.tsx only; no product changes. Native capability recheck confirms all unsupported/deferred rows remain NOT_RUN. Report: [deep input/async contracts](../../results/mini-cad-mvp/INPUT-ASYNC-DEEP-CONTRACTS-2026-11-23.md).
