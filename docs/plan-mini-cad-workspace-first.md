# Mini CAD workspace first — correction to runnable MVP execution

Date: 2026-11-17. User clarified that DXF Healing already exists and is not the Mini CAD deliverable. This corrects the execution order of [the approved runnable MVP plan](plan-mini-cad-runnable-mvp.md); it does not reopen design approvals.

**Goal:** A separate `/cad` product workspace using the selected CAD-WORKSPACE B01-MAIN-R2 layout and real scratch-document commands. The existing Healing page stays a legacy consumer. Launching it is infrastructure evidence only.

**Architecture:** Reuse the installed React/Konva renderer, shared geometry, snap functions, Zustand document state and command-history mechanism. Add a scoped Mini CAD interaction controller because the legacy repair hooks combine direct mutations, post-draw editing and repair lifecycle behavior. Use one shared authoritative entity/history store for one active scratch drawing, with tool previews held outside document history. No native/DWG admission changes.

**Authority:** `APPROVALS.md` selects the workspace, File/session, Selection/Snap/Undo, Draw, Modify and Layers/Properties contracts. Main ready/selection images and SPEC have been inspected. Implement their hierarchy; partial functions are labelled by actual availability. No modification of frozen artifacts or new design approval is needed for this correction.

## Slice A — real scratch workspace

Files:

- Create `smart-cut-quote/src/components/mini-cad/session.ts`: interaction state, finite point parsing, LINE/CIRCLE, selected Move/Copy/Delete, atomic history, Escape and transient-first Undo. Reuse existing command infrastructure; validate batches before publishing.
- Create `smart-cut-quote/src/components/mini-cad/MiniCadCanvas.tsx`: real Konva canvas, dark renderer, pointer acquisition, existing Endpoint/Midpoint/Center snap, selection, pan/zoom. No legacy Healing wrapper/load effect.
- Create `smart-cut-quote/src/pages/MiniCad.tsx` and `MiniCad.css`: approved shell hierarchy, one drawing tab, grouped tools, inspector, command input, status. Responsive measured viewport; resize/inspector changes cannot reload entities/history. File open/export remain disabled until Slice B implements persistence.
- Modify `smart-cut-quote/src/components/dxf-editor/entities/EntityRenderer.tsx`: optional dark-canvas palette; default legacy appearance unchanged.
- Modify `smart-cut-quote/src/App.tsx`: dedicated `/cad` route outside the quote stepper/layout; existing routes and license component retained. Correct the DEV link that incorrectly called Healing Mini CAD.
- Create session and mounted workspace tests under `smart-cut-quote/src/components/mini-cad/__tests__/`. Native canvas is an unavoidable test boundary; document/history/controller remain real.

Execution:

- [ ] Capture source/index/native/frozen baseline hashes and retain unrelated work. Work inline in the authorized existing app tree; no agents or checkout/reset.
- [ ] Write failing behavior tests: repeated LINE and point syntax/invalid values; CIRCLE radius; Move/Copy/Delete/history; cancel/Undo preview; atomic invalid/locked batch; redo after view/no-op; New/empty and dirty confirmation.
- [ ] Run RED with installed Node24 and Vitest `--configLoader native --maxWorkers=1`; retain exact exits/logs. Implement the minimal session to GREEN.
- [ ] Write mounted workspace tests for empty startup, command entry to real store/history, inspector toggle/remount-free resize, Undo/Redo and New confirmation. Run RED before page implementation, then GREEN.
- [ ] Implement real canvas and approved shell. Keep unavailable file/native/advanced actions visibly disabled with concrete availability text. Properties/layers observation is not editing acceptance.
- [ ] Typecheck, focused tests + existing DXF regression, frontend build. Use a unique retained artifact directory; no new native rebuild while disk-space blocker persists.
- [ ] Switch only the task-owned local server to the new bundle and `/cad`, refresh the existing native host, inspect GDI images and operate supported real input. Native pointer geometry remains a separate verification limitation; command-line keyboard operation is a real Mini CAD pathway, not injected DOM/store acceptance.
- [ ] Update matrix/status: withdraw previous Mini CAD startup PASS based on Healing; accept only observed `/cad` evidence. Complete approved contracts stay NOT_RUN until all branches are proven.

Input for the slice uses WCS XY/mm. Absolute `x,y`, relative `@dx,dy` and polar `@length<degrees` are finite/range checked; first-point relative input is rejected. LINE rejects distance <=1e-7mm. CIRCLE radius >1e-7 and <=1e6mm. History receives one intended committed operation; preview/camera/selection do not invalidate redo. Move/Copy require an eligible selection and two explicit points. LINE local Undo removes the previous segment only within the active chain; transient global Undo otherwise cancels preview first.

## Slice B — file workflow, remains next

Continue M2 of the runnable plan: bounded DXF inventory/eligibility, Open, create-only `Export DXF copy`, real reopen and source-hash preservation. Native file dialogs and native build limitations remain explicit. No browser download or alert is labelled verified persistence. Native DWG read/edit/write integration remains a distinct later gate.

## Acceptance boundary

Slice A is a new implemented scratch workspace, not a complete usable DXF/DWG release. Report source tests, inspected runtime images, real interaction and persistence separately. The old Healing launch remains useful prerequisite evidence but cannot satisfy Mini CAD startup or Mini CAD function acceptance. The final first usable release still requires Slice B.

## Slice A execution checkpoint

Source/controller/workspace implemented.20 focused +6 existing UI regressions,TypeScript and production frontend build PASS. Four compiled browser renders inspected;44 synthetic form actions PASS. [Report](results/mini-cad-mvp/WORKSPACE-2026-11-17.md). Real desktop keyboard/pointer and Slice B file acceptance remain open. Loopback new-bundle server and separate visible browser launch left for user. No native build/loaded-save gate changes.

## Direct-input recheck

[2026-11-17 recheck](results/mini-cad-mvp/DESKTOP-RECHECK-2026-11-17.md): official runtime initialization remains blocked;no new GDI frame or input.13 focused tests rerun PASS. Before M1 acceptance address source findings for additive/removal selection, idle/box Escape, exact crossing, running/one-shot snap and dirty identity, then rerun real cases. M2 remains bounded inventory/Open → create-only Export DXF copy → verified reopen. No workflow/gate has been accepted by source audit alone.

## Integration requirement: create new and edit existing

2026-11-17: user requires both direct new-part drawing and selected-file editing. Follow the [integration audit and two-mode proposal](results/mini-cad-mvp/QUOTE-CAD-FLOW-AUDIT-2026-11-17.md). Proposed main actions: Draw new part in Upload/Library; Edit in Mini CAD per file row; standalone Mini CAD sidebar entry with explicit New. Reuse the same workspace/session/output pipeline. Returning new geometry uses Add to quote; returning existing edits uses Apply changes. Unsaved quote drafts must work; standalone use must not require a quote or silently choose a destination. New navigation does not implicitly reset dirty sessions. File qualification, verified output/reopen, contour/part analysis and correct Add/Apply publication remain prerequisites. These integration actions are not yet implemented or runtime-accepted; frozen UI packages unchanged.
