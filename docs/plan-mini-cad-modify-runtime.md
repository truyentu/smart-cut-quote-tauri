# Mini CAD Modify — Trim/Extend/Offset Implementation Plan

> Execute inline with `executing-plans`; user prohibits delegation. Existing CAD-MODIFY B01 approval and the current request authorize this implementation. Preserve the dirty workspace; no staging, commits, installs, native rebuild, source DXF writes or frozen-package edits.

**Goal:** Make the approved bounded Trim, Extend and Offset workflows usable in Mini CAD, with explicit previews, atomic history and native acceptance.

**Architecture:** Add Mini CAD-local analytical geometry and a Modify controller. Retain the existing store, snapshot command, file admission and session. The controller owns boundary/target/distance/pick drafts and a candidate tied to the exact entity Map; session owns command/tool lifecycle. A compact panel exposes the approved inputs and Preview/Confirm/Cancel; the existing canvas draws blue boundaries, red removed geometry and yellow results. No shared Healing/core geometry changes.

**Tech Stack:** Existing React/Konva/Zustand/TypeScript/Vitest and running Tauri host.

## Design and authority

Frozen `approved/CAD-MODIFY/B01/SPEC.md` F-TRIM/F-EXTEND/F-OFFSET/F-MODIFY-LIFECYCLE, recorded approval in APPROVALS.md; runnable-MVP continuation authorizes runtime. No new design decision is needed. The stale NOT_REVIEWED prose in the frozen SPEC is historical; the registry governs approval.

Alternatives considered: reusing shared trimUtils would retain only one complement and admit circle boundaries, contrary to B01; porting upstream expands licensing/integration work. Selected: small original analytical functions local to Mini CAD, informed by the approved in-memory fixture and audited local references. No configured NotebookLM ID; no external API needed for this bounded 2D calculation.

WCS XY mm, coordinates ±1e6, EPS=1e-7 mm, pick distance2mm, ambiguity0.5mm as approved fixture defaults. Use length-scaled parameter tolerances and normalized directions for intersections; reject collinear overlap and ill-conditioned near-parallel cases rather than guessing. This does not certify a general production numerical profile.

Trim removes the interval containing the pick, preserving both complements and original direction. First retained segment keeps ID; additional segment gets a new ID at commit only. Extend changes the chosen endpoint to the nearest forward intersection with a finite LINE boundary. Offset creates a new LINE/CIRCLE, preserving source style/layer. Hidden boundaries excluded; locked visible LINE may bound, but locked/hidden/unsupported targets reject. All source entities remain unchanged before confirmation.

Quick uses visible LINEs excluding target. Explicit requires a nonempty accepted LINE set and excludes target during calculation. Every edit to boundary/target/distance/pick clears the candidate. Exact Map reference guard rejects stale preview; one accept creates one transaction. Undo clears input/preview, then cancels active tool, then undoes document; Redo idle only. Error/cancel preserve Redo.

## Tasks

- [x] Snapshot checkpoint/matrices, HEAD/index, approvals/frozen SPEC/native EXE, scoped sources and current deployment under `debug_output/cad-mvp/modify-runtime-20261121/`; retain backups before edits.
- [x] Add `__tests__/modifyGeometry.test.ts`: analytical fixture oracles for middle/end/reversed Trim, finite/hidden/locked boundaries, no-cut/ambiguous/overlap guards, Extend both ends/nearest forward boundary, Offset sides/inward collapse/limits. Run RED before adding `modifyGeometry.ts`.
- [x] Implement local geometry returning result entities without allocating IDs or mutating input. Run GREEN. Public shape: `calculateModify(tool, target, boundaries, pick, distance?) -> { result, removed? }`, throwing useful errors for rejected candidates.
- [x] Add `__tests__/modifyRuntime.test.tsx` with real form/session/store and native IO/canvas render mocks. Exercise controls/aliases, explicit boundaries, invalid draft clears candidate, stale Map rejects accept, ID/style/history round-trip, preview-first Undo/active Redo refusal, cancellation and branch preservation. Run RED before `modifyController.ts` and session/UI integration.
- [x] Implement `modifyController.ts`; wire `session.ts` tool aliases TR/TRIM, EX/EXTEND, O/OFFSET, candidate cancellation/history and point routing. Add `ModifyPanel.tsx`, enable toolbar tools in `MiniCad.tsx`, and render boundary/result/removal overlays in `MiniCadCanvas.tsx`. Extend CSS only for the bounded panel.
- [x] Add canvas-event tests for raw target/pick acquisition (no object-snap displacement of remove/endpoint/side picks), blue boundary overlays and red/yellow candidate overlays; run RED/GREEN. Keep point precision and existing Draw/Move/Copy regressions passing.
- [x] Run focused tests, all Mini CAD tests, TypeScript and frontend build. Retain every failed attempt and RED/GREEN evidence. Review actual diff inline; no agents.
- [x] Deploy verified frontend additively to existing loopback task server with index backup/old assets retained. Reload only the clean disposable app. Use official CUA for native Trim middle/end, explicit/Quick, Extend, Offset LINE/CIRCLE, invalid input/cancel/history. Save/inspect guarded captures; source file immutable, no Export/Apply/database.
- [x] Write result report/ordered native ledger; append bounded evidence to existing matrix without claiming unseen UUID/native graph proofs. Prepend PROJECT_STATUS with Buffer.concat and retain exact historical bytes. Verify hashes, HTTP bundle/source pins, links, counts and scoped whitespace. Stop before Layers/Properties.

## Commands

From `smart-cut-quote/`: `node node_modules/vitest/vitest.mjs run --configLoader native --maxWorkers=1 --testTimeout=15000 src/components/mini-cad/__tests__/modifyGeometry.test.ts` and the corresponding runtime/canvas tests; full directory `src/components/mini-cad/__tests__`; `node node_modules/typescript/bin/tsc --project tsconfig.json --noEmit`; `node node_modules/vite/bin/vite.js build --configLoader native --outDir ../debug_output/cad-mvp/modify-runtime-20261121/frontend-dist --emptyOutDir false`. Capture command/exits/logs with overwrite guards.

## Acceptance limits

Trim/Extend LINE only; Offset LINE/CIRCLE only. Curves/PLINE offset, layers engine, native DWG, production Save, opaque native UUID parity and all previously gated contracts remain outside this slice. New original-MVP cases are not invented to inflate the 30-case count; add bounded function evidence while preserving original criteria.

## Result

Bounded Trim/Extend LINE and Offset LINE/CIRCLE implementation and native fixture acceptance completed. [Report](results/mini-cad-mvp/MODIFY-RUNTIME-2026-11-21.md) · [Matrix](mini-cad-mvp-acceptance-matrix.json). 41geometry/12runtime/4canvas new tests; full226/226 in22files, TypeScript/build exit0. RED/GREEN and first runtime setup failure retained; inline review, no independent reviewer. Six final native transactions Undoall to6clean, Redoall to11dirty, Undoall to6clean; source geometry/file preserved. Exact UUID/style parity is automated-only. Original30cases remain10PASS/20NOT_RUN; all46fullcontracts remainNOT_RUN; nativeDWG/productionSave BLOCKED. Fresh evidence/docs/hash/HTTP verification recorded in debug_output/cad-mvp/modify-runtime-20261121/verification.json. Next Layers/Properties. No next milestone started.
