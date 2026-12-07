# Mini CAD runnable MVP Implementation Plan

> **For agentic workers:** Use `executing-plans` inline, task by task. User instructions prohibit delegation/subagents. Follow existing approvals without requesting them again for routine work within the selected scope.

**Goal:** Produce the smallest usable CAD 2D runtime, operate it directly with Computer Use, compare observed behavior with the selected spec, and fix defects in short verified cycles.

**2026-11-17 user correction:** DXF Healing already exists; launching it is infrastructure evidence, not implementation/startup of Mini CAD. Execute [workspace-first correction](plan-mini-cad-workspace-first.md) now: distinct `/cad` and the approved workspace with real scratch commands, followed by bounded DXF file flow. Do not gate workspace implementation on automating legacy Healing. Prior Healing startup PASS is withdrawn from Mini CAD acceptance; retain its logs/images as legacy-host evidence.

**Architecture:** Reuse the existing React/Konva editor and shared geometry/commands. First qualify a bounded scratch/DXF editing profile with explicit DXF-copy export; keep the native DWG harness isolated until its own writable-profile proofs are accepted. Implement the already approved workspace progressively around the running editor, with one authoritative document state per runtime session.

**Tech Stack:** Existing React19, Konva, Zustand, TypeScript5.8.3, Vite7.2.2, Vitest4.1.1, Tauri2/Rust; current Computer Use runtime and, if needed, a validated SmartCut-scoped GDI capture adapter.

## Direction and authority

2026-11-17: user requested a runnable minimum first, followed by direct Computer Use/GDI testing against the spec and fixes. This plan replaces the previous *execution order* that kept all product work behind broad native-DWG preservation research. It does not declare native DWG preservation, loaded transactions, regeneration or production Save complete.

Active reference authority: [APPROVALS.md](APPROVALS.md), then each selected frozen SPEC. Use `approved/CAD-WORKSPACE/B01-MAIN-R2` as the main UI foundation. Workflow baselines remain File/session B02; Selection/Snap/Undo B01; Draw B01; Modify B01; Layers/Properties B01. Curves, transforms and advanced layers retain their separate approvals. Parent workspace layout approval does not confer function acceptance. Do not alter frozen packages or regenerate their hashes.

Source evidence: [direct code audit](results/mini-cad-p0/CODE-READINESS-AUDIT-2026-11-17.md). Existing main app has an editor, but lifecycle reload, command bypass and lossy direct Save are real blockers. `.worktrees/cad-p0` stays at R42 `d694e51ff33e9fc8f19c6af00bd8b2ad194908ec` unless a later native task explicitly changes it.

Approaches considered: (1) reuse and correct the running editor, selected for the earliest real feedback; (2) finish every native gate first, retained as a separate later track; (3) replace the editor/fork another full CAD, rejected for this MVP because it adds integration and licensing work before testing the existing foundation.

## What counts as the first usable version

- A real local application window reaches a functioning canvas; the start command, URL/route, process and build are reproducible. Initial target is Tauri/Windows. A browser development host can validate the shared editor earlier if desktop startup is blocked, with desktop/file-dialog acceptance still open.
- New drawing and bounded DXF open; pan/zoom/fit; click/window/crossing selection; Endpoint/Midpoint/Center snap; LINE and center-radius CIRCLE; Move/Copy/Delete; Escape cancel and working Undo/Redo.
- Sidebar/resize do not reload documents. One completed operation makes one intended transaction; transient preview, camera and selection do not become document history.
- Real export to a newly named DXF copy, then real reopen and geometry/profile comparison. The source file is never overwritten by this MVP path. The old alert/console-only Save callback in `DxfEditorTest.tsx` is not persistence evidence.
- Ineligible DXF content is detected before enabling edits/export. The initial writable profile is planar LINE/CIRCLE/ARC +Z and straight zero-width POLYLINE/LWPOLYLINE with supported fields, finite coordinates, explicit mm units ($INSUNITS=4) and audited appearance; scratch documents also declare mm. Other/unknown units remain read-only or rejected in this first slice. A family/property not preserved by the bounded writer makes the file read-only or rejected; do not infer eligibility from what the canvas renders. ARC import/round-trip does not imply ARC drawing or Move support: the tool's admitted family subset is validated separately.
- Native DWG mutation/Save, dimensions/text/hatch/block/constraint editing, unsupported bulges/widths/3D, and advanced tools are outside first-release acceptance. Their spec entries stay visible in the matrix as deferred. Optional existing ARC/Join tools cannot count as accepted before their own cases pass.

This is a runnable CAD MVP, not full File/session or native AutoCAD compatibility. `Export DXF copy` is a distinct capability, not a relabeling of approved `F-SAVE`/`F-SAVE-AS`. DWG remains the final target; no silent DWG-to-DXF replacement is introduced.

## Milestones and stop conditions

| Milestone | Deliverable | Exit evidence |
| --- | --- | --- |
| M0: visible runtime | Launch existing editor, retain approved shell as reference, immediately reproduce known issues through real input | Inspected actual initial/after images and startup identity; failures recorded, not hidden |
| M1: minimum editing | Correct lifecycle, history, cancel, selection/snap and basic draw/modify operations | Required editing cases pass in real UI and focused regressions |
| M2: usable DXF-copy workflow | Bounded open, inventory, create-only export, verified reopen and failure handling | All required MVP matrix rows pass with UI and file evidence; source hashes unchanged |
| M3: basic spec coverage | Continue **File/session -> Selection/Snap/Undo -> Draw -> Modify -> Layers/Properties**, each workflow in its own reviewable slice | Per-function matrix coverage; no claim that one basic branch covers its whole spec |
| M4: native DWG editing | Resume preservation/corpus/profile proofs, loaded transaction, safe native Save and real native bridge | Existing native gates and independent interoperability acceptance |
| M5: expanded CAD | Remaining approved curves/transforms/advanced layers, solver/annotation and SmartCut packaging | Relevant runtime and interoperability cases, packaged clean-machine test |

Do not wait until M3-M5 are complete to start Computer Use. The first direct observation belongs to M0; each M1/M2 fix is checked in the live app immediately after focused verification. M0 may have documented failures; only M1+M2 required cases qualify the first usable version.

## Workspace and file ownership

Execute app changes in the existing main app tree; `.worktrees/cad-p0` is a separate sparse native harness and does not contain the app. Before edits record main index/diffs and hash any already modified file, especially `smart-cut-quote/src-tauri/Cargo.toml`; preserve user work. Stage only reviewed task files if creating local checkpoints. Never reset/clean/delete/copy the entire workspace or stage unrelated files.

| Responsibility | Exact existing/new paths |
| --- | --- |
| App entry and minimum host | Modify `smart-cut-quote/src/App.tsx`; create `smart-cut-quote/src/pages/MiniCad.tsx`; keep existing repair consumers compatible |
| Running component regression entry | Modify `smart-cut-quote/src/pages/DxfEditorTest.tsx`; no success alert as a substitute for writes |
| Layout/reference | `docs/approved/CAD-WORKSPACE/B01-MAIN-R2/SPEC.md`; runtime components under `smart-cut-quote/src/components/dxf-editor/` |
| Lifecycle and input | Modify `DxfRepairEditor.tsx`, `EditorCanvas.tsx`, `ui/Toolbar.tsx` in that component directory |
| Document/history | Modify `packages/core/src/lib/dxf-editor/store.ts`, `types.ts`; reuse `commands/`; create `commands/ReplaceEntitiesCommand.ts` for one committed before/after batch if required |
| Tool adapters | Modify `tools/useSelectTool.ts`, `useMoveTool.ts`, `useCopyTool.ts`, `useDrawLineTool.ts`, `useDrawCircleTool.ts`; audit trim/extend/join/arc before exposing them as accepted |
| Input/export profile | Create `smart-cut-quote/src/services/cadMvpDocumentService.ts`; reuse `dxf-parser` and existing DXF converters behind explicit eligibility checks |
| Create-only verified file copies | Create `smart-cut-quote/src-tauri/src/commands/cad_mvp_files.rs`; register narrowly in `commands/mod.rs` and `src-tauri/src/lib.rs`; reuse installed dependencies |
| Focused tests | Create `smart-cut-quote/src/components/dxf-editor/__tests__/editorLifecycle.test.tsx`, `editorHistory.test.tsx`, and `src/services/__tests__/cadMvpDocumentService.test.ts` |
| Startup/tests | Modify `smart-cut-quote/vite.config.ts`, `vitest.config.ts`, `package.json` only as needed for the current installed toolchain |
| Coverage and evidence | `docs/mini-cad-mvp-acceptance-matrix.json`, `.md`; append run results under `debug_output/cad-mvp/<run-id>/`; write issues under `docs/results/mini-cad-mvp/` |

## First execution slice and checkpoints

Task 1/M0 is the next runnable slice. Tasks 2-5 are a sequenced backlog, not a requirement to finish before opening the app. For each fix: observe the live failure, add the focused regression, make the smallest correction, run that regression, and repeat the same live case. Keep exact source paths in the ownership table; retain existing APIs until the specific task inspects their call sites. Finish each task with a local reviewed checkpoint when its checks pass; stage only its named files and preserve preexisting edits. No automatic merge, push or deployment.

### Exact startup config correction

Both `smart-cut-quote/vite.config.ts` and `smart-cut-quote/vitest.config.ts` already import `path`. Add this import and module directory value, then replace their `__dirname` references:

```ts
import { fileURLToPath } from 'node:url';

const configDir = path.dirname(fileURLToPath(import.meta.url));
```

Use `path.resolve(configDir, '../packages/core/src')` for the shared `@smart-cut/core` alias in both configurations. The alias must point at the same actual source for app and tests; do not install or substitute a different package. The dev script and Tauri override are specified in Task 1 below. Validate this small startup correction before adding a new page.

## Task 1: unblock startup and obtain the first real frame (M0)

- [ ] Record `node --version`, local Vite/Vitest versions, installed Rust toolchain, main/native revisions and source hashes. Reuse installed tools; no SDK purchase, network install or security-setting change is part of this plan.
- [ ] Fix ESM config directory handling in both config files. Use `import { fileURLToPath } from 'node:url'` and `const configDir = path.dirname(fileURLToPath(import.meta.url))`; replace their `__dirname` expressions with `configDir`. Keep the `@smart-cut/core` alias in Vite and add the same alias in Vitest for actual shared-source tests. This addresses the observed alternate-loader failure without changing application behavior.
- [ ] Run these commands from `smart-cut-quote/`, retaining exact exits/logs:

```powershell
node node_modules/typescript/bin/tsc --project tsconfig.json --noEmit
node node_modules/vitest/vitest.mjs run --configLoader native src/services/__tests__/dxfServices.test.ts
node node_modules/vite/bin/vite.js build --configLoader native --outDir ../debug_output/cad-mvp/<run-id>/frontend-dist --emptyOutDir false
```

`<run-id>` is the unique current evidence directory, created once before the run. Expected: config loads; report actual assertions/build failures separately. Audit baseline: tsc passed, default esbuild config loading hit ancestor Access denied, and native/runner loaders hit `__dirname`. Do not solve this by loosening OS security or assuming tests ran.

- [ ] Add a local dev script `"dev:cad": "vite --configLoader native --host 127.0.0.1 --port 1420 --strictPort"`. Use a task-local Tauri config override with `{"build":{"beforeDevCommand":"npm run dev:cad","beforeBuildCommand":""}}` for the development launch; preserve production config and security/license guards. `node node_modules/@tauri-apps/cli/tauri.js dev --config <override-path>` is supported by the installed CLI; record the exact override and local toolchain environment in evidence.
- [ ] Inventory existing windows/processes, launch/reuse only the intended local test instance, then open `/dxf-editor-test` initially. Once `MiniCad.tsx` exists, `/cad` becomes the stable entry. The test route must not silently invoke the old source-overwrite Save path.
- [ ] Inspect the actual canvas and immediately reproduce sidebar/resize data loss and Draw/Move/Delete Undo behavior through real input on scratch data. Record failures before fixing. If license/authentication blocks the production host, do not bypass it: component testing can use a separate local dev harness with protected native services disabled, and production-host acceptance remains BLOCKED.

## Task 2: fix lifecycle/document ownership (M1)

- [ ] Add focused regression cases for loading a nonempty document, New/empty document, sidebar toggle, resize and switching the active document. After drawing/moving, capture entities/history/state, trigger the view change, and assert those document values are unchanged.
- [ ] Run the focused test and observe the existing effect reset/reload failure. Retain the audit's original callback probe as prior evidence; do not treat it as a mounted-component test.
- [ ] Separate document load/unload from camera/layout effects. The load effect must depend on explicit document identity/replacement only; sizing/sidebar effects may adjust viewport/camera but may not call `reset()` or `setEntities(initialEntities)`. New/empty must explicitly replace entities rather than skip initialization because length is zero.
- [ ] Re-run the focused test; then use Computer Use to draw a line, resize/toggle the sidebar and verify its exact endpoints/entity count remain. Inspect before/after images and record geometry; a visually similar background alone is insufficient.

## Task 3: connect every exposed edit to command history (M1)

- [ ] Add behavioral regressions for draw/add, move, copy, delete, mixed invalid/locked batch, Escape preview cancel, Undo during preview, redo after view changes/no-op and branch-after-Undo. Use the actual tool/toolbar pathways; store-only positive tests cannot prove wiring.
- [ ] Keep direct store mutation private to document load and transient interaction. Draw/Delete use existing Add/Delete commands; multi-entity operations use one before/after replacement command or existing BatchCommand. A replacement command must retain exact prior/new entities and IDs, validate all targets before publish, restore on undo, and perform no mutation for a rejected/canceled/no-op operation.
- [ ] Treat drag as preview state, then publish one command on pointer-up; Escape discards preview. Do not store every mousemove in history or read already-preview-mutated geometry as the before-state. Apply the same contract to selection-drag and the Move tool.
- [ ] Run focused tests to GREEN, then direct UI draw -> move -> copy -> delete -> Undo/Redo each operation. Verify original coordinates, copy IDs, counts and redo-branch behavior. Reopen the sidebar and change zoom between operations to catch history/lifecycle interactions.

## Task 4: expose the bounded minimum workspace and input (M1)

- [ ] Create `/cad` using the real editor and the selected approved shell hierarchy; replace test alerts with real actions. Keep the existing PartLibrary/FileList repair flows working. Do not redesign approved layouts or create a new approval baseline for routine implementation.
- [ ] Expose New, Open DXF, Export DXF copy; select/pan/zoom/fit; line/circle; move/copy/delete; snap, Undo/Redo and cancel. Keep unsupported functions disabled with their matrix status; no working-looking button that only logs success.
- [ ] Use the approved workflow contracts for point prompts, finite numeric input/units, running snap, transient cancel and atomic mixed locked targets. Reuse actual existing geometry tools, fixing any spec discrepancy found in the live case before expanding scope.
- [ ] Test at the actual native window size and, where the desktop permits, 1600x1000 and 1280x800 client layouts. Record client pixels/DPI rather than assuming browser viewport equals outer window. First prove minimum cases; PLINE/RECTANG and additional Modify/Layers functions follow as separate M3 slices.

## Task 5: bounded DXF import and real create-only export/reopen (M2)

- [ ] Add fixtures for supported primitives, an empty drawing, missing units, nonfinite geometry, bulge/width, text/block/hatch, hidden/frozen/locked state and unsupported appearance. Parse a separate source inventory before projection; keep source bytes/path/SHA distinct from the editable scratch document. Never infer a full source document from its rendered entity array.
- [ ] Eligibility is explicit: supported family/plane/fields/units plus writer coverage. Inspect raw section/tag/resource inventory as well as parser output, since parser omission must not hide unsupported data. Reject writable qualification for unhandled object/application/owner/reference payloads. If a source property would be lost, keep the source read-only or reject the operation with a concrete inventory reason. Do not fallback unknown entity types to POLYLINE, silently flatten bulge, or silently drop hidden data. Read-only import is not a certificate of native preservation.
- [ ] Export only to a new path outside the immutable fixture/source set. Backend opens with create-new semantics, writes/flushes a staging file, reopens and checks declared version/units/entity geometry and supported properties, then publishes without replacement. Existing target or any write/verification failure reports failure, preserves the source and keeps the current document. Keep failed artifacts with diagnostics rather than destructive cleanup.
- [ ] UI must say `Export DXF copy`; export does not change the original source path or pretend native Save completed. `F-SAVE`/`F-SAVE-AS` remain deferred. Cancellation/error does not mark the original session clean or close a dirty document. Handle unsaved-close with explicit choices appropriate to the bounded copy workflow, without silently discarding edits.
- [ ] Reopen the actual exported file through the runtime; compare analytical LINE/CIRCLE/ARC/straight-POLYLINE fields and units to the committed state. First export target is AC1015 with explicit mm units. Numeric readback policy is abs(a-b) <= 1e-9 + max(abs(a),abs(b))*1e-12 in mm; normalize angular fields and use the same numeric form in declared degrees. Input degeneracy 1e-7 mm and screen acquisition radii are separate policies. Use an additional raw-tag/separate test-reader check to catch shared-writer/reader mistakes, without claiming independent AutoCAD acceptance. Retain original source SHA, output SHA and readback inventory. Only scratch/qualified DXF output is accepted here; native DWG output is not attempted.

## Task 6: operate, compare, fix and repeat (starts at M0)

- [ ] Read current Computer Use skill/runtime documentation and run its capability/inventory preflight for this session. User has requested direct local-app testing and GDI fallback; reuse that authorization for ordinary test operations within disposable drawings/copies. Select the exact returned app/window; do not guess PID/HWND or route clicks from remembered coordinates.
- [ ] For every case use **observe and inspect -> one real action -> fresh observation -> compare with spec/data**. Recheck focus before typing. Enter is a key action, not an embedded control character. Use real canvas drag/point input and actual dialogs, not direct DOM handler calls as UI acceptance.
- [ ] Log case ID, baseline/function ID, runtime profile, revision/source hashes, fixture hash, expected/observed geometry, before/after evidence, outcome and defect. For a bug: retain failing input/frame, write the narrow regression, fix the cause, rerun that case plus affected neighbors, then update its status. Do not restart the entire native research suite for each low-impact UI fix.
- [ ] On a native capture/input failure follow `desktop-app-recovery`: refresh identity, one bounded retry/reset sequence, then mark native capture UNVERIFIED. Never retry an input whose result is unknown without a new observation.
- [ ] If capture still fails, validate a **SmartCut-specific capture-only** adapter before GDI use. The bundled PowerMill adapter is not valid for this executable. Any new project helper lives at `scripts/cad-ui-capture.py`, pins the actual executable/PID/HWND/client bounds/visibility/foreground/DPI/occlusion and saves a fresh PNG plus timestamp/method/SHA sidecar. Open and inspect the PNG. Input remains on the official Computer Use runtime; no generic SendInput fallback.
- [ ] If fallback cannot establish a fresh image or official input remains unavailable, mark that live case BLOCKED and continue independent code tests. GDI capture success is not interaction proof; automated tests are not a substitute for unobserved UI acceptance. Do not automate security/authentication/Codex screens or alter provider/UAC/privacy settings.
- [ ] Keep session evidence immutable under `debug_output/cad-mvp/<run-id>/`: startup log, target identity, screenshots/sidecars, action log, case results, source/output hashes and defect repro. Close only test-created instances through normal app controls after verifying no user document will be discarded.

## Task 7: qualify the MVP and choose the next observed workflow (M2 -> M3)

- [ ] Every `MVP_REQUIRED` row in the [acceptance matrix](mini-cad-mvp-acceptance-matrix.md) must PASS for the exact tested revision/profile, including UI interaction and persistence evidence where applicable. NOT_RUN/BLOCKED/FAIL is not PASS. Retain a previous run when a new build changes relevant behavior.
- [ ] Run relevant component/service regressions, TypeScript and the actual frontend/Tauri development build. A browser-only run is labelled browser-only; desktop/file-dialog cases cannot be marked passed from it. The initial native R42 tests remain prior separate evidence, not MVP acceptance.
- [ ] Publish the runnable entry/start command and observed supported-function list, with a compact defect list. Then continue the first missing basic workflow in the original approved order, running and reviewing it separately before moving to curves/transforms/advanced layers.

## Native track retained after the runnable slice

Keep all native blockers, source pins, fixture/provenance work and R42 findings. Resume independent native baseline/font/spelling/fit, dimension regeneration/private dependencies, the four missing corpus groups, loaded transactions, history memory/saved state, safe-save/recovery and independent CAD acceptance when they serve the selected native runtime slice. Do not remove guards to make a demo appear writable. Later native integration replaces the scratch adapter as document authority, not a second mutable UI copy of the loaded DWG.

## Planning baseline status (superseded by the M0 checkpoint below)

This update creates the plan and the traceability matrix only. M0-M2 implementation, launch, Computer Use capability preflight and SmartCut GDI validation are **NOT_RUN** in this turn. No app source, approved baseline, native guard or prior acceptance result is changed by planning. The selected approach and deferred native work are explicit so continuation starts at **Task1/M0**, not another broad preservation-only checkpoint.

## M0 execution checkpoint — 2026-11-17

[Report](results/mini-cad-mvp/M0-2026-11-17.md). ESM config correction/dev:cad implemented; before commands fail at __dirname, after TypeScript + selected7 DXF tests + frontend build PASS. Vite starts and the test route returns HTTP200. New native build fails with disk-space error112. Prebuilt host has a Windows process/window but no observed canvas. Computer Use app approval times out and no target is returned; browser control fallback fails. No editor input, screenshot/GDI validation or direct defect reproduction. MVP-RUN-01 BLOCKED, all other live cases NOT_RUN.

Next action stays M0: establish permitted SmartCut window access and inspect/reproduce the actual editor; M1 source fixes have not started. Do not skip the real-input gate or weaken native/licensing guards. See the report for reproducible commands, exact failures and retained evidence.

## M0 recovery checkpoint — 2026-11-17

[Recovery report](results/mini-cad-mvp/M0-recovery-2026-11-17.md) supersedes the previous runtime-access blocker. The exact prebuilt desktop host + verified frontend bundle now renders the real editor. Guarded GDI images inspected; L/Escape/G/S keyboard input observed. MVP-RUN-01 startup-only PASS for this pinned combination, not a fresh native build or M1/M2 acceptance. New App DEV link typechecks but is outside the tested older production bundle. Seven capture guard tests PASS.

M0 remains partial: pointer input is BLOCKED by coordinate input geometry is unavailable; sidebar/resize-after-edit and Draw/Move/Delete Undo reproductions remain unperformed. Native capture remains UNVERIFIED; GDI is capture-only. Actual1080x1857/96DPI layout clips the right panel/controls. Native compilation still BLOCKED by error112. App and loopback static server left available; report/manifest pin commands, assets and processes.

Next: supported pointer channel or observed user-performed edit reproduction, then Task2 lifecycle and Task3 history regressions/fixes. Independent source/regression preparation can continue without converting it to live acceptance. All29 other cases and46 complete function contracts remain NOT_RUN; native loaded transactions/production Save remain BLOCKED. Approved packages and existing native track are unchanged.

## Distinct workspace execution checkpoint — 2026-11-17

The user correction is implemented in the new /cad scratch workspace; legacy Healing is no longer the product test entry. See [report](results/mini-cad-mvp/WORKSPACE-2026-11-17.md).26 automated tests/typecheck/frontend build and inspected browser renders pass. Desktop real input remains unverified because the tool runtime failed; Open/Export/native DWG remain pending. No complete MVP/function acceptance is granted from synthetic browser actions. Continue actual workspace verification and bounded file workflow.
