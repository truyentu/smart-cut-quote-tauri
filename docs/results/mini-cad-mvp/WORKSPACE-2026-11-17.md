# Mini CAD workspace — first implemented scratch slice

Date: 2026-11-17. [Workspace-first plan](../../plan-mini-cad-workspace-first.md) · [runnable roadmap](../../plan-mini-cad-runnable-mvp.md). Evidence: `debug_output/cad-mvp/workspace-20261117/`.

## Correction and result

DXF Healing was an existing feature. The earlier launch of `/dxf-editor-test` is retained as host/editor infrastructure evidence; its Mini CAD startup PASS has been withdrawn. This slice implements a **new `/cad` workspace**, rather than renaming or wrapping Healing.

The new workspace follows the approved CAD-WORKSPACE B01-MAIN-R2 hierarchy: SmartCut header, drawing tab, file/history and Draw/Modify groups, dark canvas, inspector, command line and status controls. It starts with a genuine empty mm scratch drawing. The old quote layout/stepper and Healing Save callback are absent from `/cad`; legacy routes are retained.

Source now connects LINE/CIRCLE creation, numeric/point input, selection, Move/Copy/Delete, Undo/Redo, Cancel, Grid/OSNAP, pan/zoom/fit and New with a discard confirmation. Properties/Layers are read-only observations in this slice. Open DXF, Export DXF copy and unavailable advanced commands are explicitly disabled. This is **not** a completed file-capable Mini CAD release.

## Implementation and document authority

- `src/pages/MiniCad.tsx`, `MiniCad.css`: dedicated product workspace and lifecycle. Viewport/inspector changes do not initialize/reset documents. `/cad` is a separate top-level route in App; the existing licensing component/service remains unchanged. Sidebar and the DEV entry lead to `/cad`.
- `src/components/mini-cad/session.ts`: scoped scratch interaction controller using the existing shared Zustand entity/history store. One committed operation is one before/after command. Preview/points stay outside document history. It reuses existing types/geometry and the command interface; it does not introduce a second mutable entity document.
- `MiniCadCanvas.tsx`: real Konva rendering, existing entity renderer, geometry helpers and Endpoint/Midpoint/Center snap. It measures its container, with a dark palette added as an optional renderer property; the repair renderer's default light appearance remains unchanged. Existing repair hooks and their known lifecycle/history defects are not silently claimed fixed.
- LINE accepts successive absolute `x,y`, relative `@dx,dy` or polar `@length<degrees` points. Enter finishes; local Undo removes the last chain segment. CIRCLE accepts a center and radius/second point. Move/Copy use a selected LINE/CIRCLE batch, a base and destination; Copy retains its base for repeat. Missing/hidden/locked/stale targets reject the complete edit. Nonfinite/out-of-range coordinates, invalid radius and degenerate/no-op operations do not publish history or destroy redo. Escape cancels transient state; global Undo cancels other previews before reverting committed geometry.
- One active scratch drawing is implemented. Drawing-tab multisession, full Properties/Layers mutation, native document authority/history budgets, qualified import and persistence remain separate work. Session snapshots are bounded to this scratch implementation, not a native preservation certificate.

A mounted regression exposed duplicate React: app React/React DOM19.2 versus root React18.3.1 loaded through the shared Zustand dependency. The configs now deduplicate React/React DOM/Zustand; Vitest inlines Zustand so tests resolve the same React as the renderer. No dependency version/install or node_modules edits were made for this fix. The initial invalid-hook failure log is retained.

## Verification

| Evidence | Result and boundary |
| --- | --- |
| Initial behavior RED | 13 new tests fail; 7 existing DXF tests pass. Initial missing-module attempt retained separately. |
| Focused GREEN | **20/20 PASS**: 9 session, 4 mounted workspace, 7 existing DXF service tests. Mounted tests mock only the native canvas boundary, not document/history/controller. |
| TypeScript | `tsc --noEmit`, exit0. |
| Production frontend | Vite7.2.2 build PASS, 13,411 modules; existing large-chunk/dynamic-import warnings. No fresh Tauri/native build is claimed. |
| Existing mounted UI regressions | **6/6 PASS** across LicenseStatusBadge, ActivationDialog and MaterialSelector after dependency deduplication. |
| Browser ready rendering | Inspected actual Edge headless PNGs at1600×1000,1280×800 and1080×1857/DPR1. Each reports matching viewport/scroll dimensions, no broken images or browser errors. Compact inspector scrolls vertically without page overflow. |
| Browser form/render integration | 44 documented helper actions PASS: LINE creates four rectangle edges, CIRCLE adds one circle, ALL/Move/Undo/Redo/Copy yields10 entities; inspector toggles retain10. Inspected PNG shows original selection and copied geometry. These are **synthetic DOM/form actions**, not real keyboard/pointer or native acceptance. |
| Native Computer Use | `list_windows` timed out twice. One runtime reset succeeded, then initialization failed: `failed to write kernel assets: The system cannot find the path specified. (os error 3)`. No new native input/capture attempted from stale state. |
| GDI | Existing SmartCut adapter unchanged. No new live GDI capture because no fresh official native selection could be obtained. |

The first headless capture inside the sandbox failed (`CDP disconnected`, GPU process unusable). Retained browser logs show the failure. The same installed helper/browser outside the sandbox captured successfully with its normal browser sandbox enabled; no security flags/settings or skill changes were introduced. These browser profiles contain only local scratch testing.

All four PNGs were opened and visually inspected. `visual-inspection.json` records image hashes/observations separately from the original helper sidecars. They are actual compiled product renders, not approved mockup images. Intentional differences from the approved sample: empty scratch drawing, actual layer0, only implemented controls enabled, unavailable file/native actions explained, and no sample DWG title/dimensions suggesting unimplemented compatibility.

## Run and current boundary

The exact successful frontend artifact is `debug_output/cad-mvp/workspace-20261117/frontend-dist/`. Task-local server PID14360 serves it at **http://127.0.0.1:1420/cad**, bound only to loopback. Root and the previous test route redirect to `/cad` in this local server. Only the prior task-owned server PID11592 was replaced, after exact command-line validation; the old artifact/logs remain intact.

The installed Edge was launched in a visible app window with a separate project-local profile (launch PID15960) for the user. The visible-window launch is process evidence only; it was not inspected/controlled via Computer Use. The inspected headless renders above are separate evidence. The old SmartCut native window may still show its old page until refreshed; do not report that window as the newly observed `/cad` runtime.

To restart this exact local artifact after checking port ownership:

```powershell
node debug_output/cad-mvp/workspace-20261117/serve-cad.cjs
```

The normal development command remains `npm run dev:cad` inside `smart-cut-quote/`, then `/cad`. New native compilation still needs resolution of the previously observed disk-space error112; no cleanup is authorized/performed here.

Try command input: `LINE` → `0,0` → `100,0` → empty Enter, then `CIRCLE` → `50,40` → `15`. `ALL` selects geometry; `MOVE` → `0,0` → `@10,20` moves it. `UNDO`/`REDO` operate on committed commands; F2 focuses input and Escape cancels. This is a scratch session: refresh/close can lose edits, and export is not implemented yet.

## Acceptance and next work

MVP-RUN-01 remains **BLOCKED for desktop acceptance**, with browser rendering evidence recorded. The other29 required live cases and all46 complete approved function contracts remain NOT_RUN. Source/regression and browser render results do not promote those complete contracts. Native loaded transactions and production Save remain BLOCKED; no source file was opened/overwritten/exported.

Next: verify real keyboard/pointer interaction on `/cad` when Computer Use is available, resolve any basic input/history discrepancy, then implement bounded DXF inventory/Open → create-only Export DXF copy → verified reopen. Continue full File/session → Selection/Snap/Undo → Draw → Modify → Layers/Properties coverage as separate slices. Do not return to treating Healing as the Mini CAD deliverable.

Known input gaps before full spec acceptance: box crossing currently uses entity bounding boxes; exact stroke/rectangle intersection, complete grips/selection branches, one-shot snap override and all fit/input edge cases still require focused implementation/verification. The source tests here are not a full Selection/Draw/Modify acceptance suite.

Approval packages/registry, native R42 worktree, existing repair/editor algorithms and unrelated dirty work are preserved. `verification.json` retains the first integrity/source/artifact/link/server checks (17 pass, one status-line-ending mismatch); `verification-final.json` verifies restoration of the exact historical status bytes and unchanged product/artifact hashes. No agents, Git staging/commit, merge, push, deletion, broad process cleanup or native admission relaxation.
