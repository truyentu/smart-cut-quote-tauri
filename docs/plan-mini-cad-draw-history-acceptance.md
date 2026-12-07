# Mini CAD — Draw and full-history acceptance

> Execute inline with executing-plans. User instruction prohibits delegation. Continue the approved runnable MVP; this task does not alter frozen designs or native DWG gates.

**Goal:** Complete bounded native LINE/CIRCLE acceptance and exercise all exposed edit operations through Undo/Redo, including branch invalidation and dirty-source restoration.

**Architecture:** Retain the production MiniCad command form, session and shared store. Use the immutable AC1015/mm four-entity DXF fixture in the disposable SmartCut window. Mounted tests supplement native observations with exact entity IDs/properties and history references; they do not substitute for unseen native behavior.

**Tech stack:** React/Konva/Zustand/TypeScript/Vitest, existing Tauri host and loopback frontend. No install or native rebuild.

## Scope and authority

APPROVALS registry: CAD-DRAW B01 F-LINE/F-CIRCLE/F-DRAW-LIFECYCLE and CAD-SELECTION-SNAP-UNDO B01 F-UNDO/F-REDO. Original cases: MVP-LINE-01, MVP-CIRCLE-01, MVP-HISTORY-01, MVP-HISTORY-04; Delete paths are a necessary history neighbor (MVP-DELETE-01). Exact native UUID parity is not exposed by the current UI; keep any complete case requiring unobserved assertions explicitly open.

Source: debug_output/cad-mvp/selection-live-20261121/selection-snap-fixture.dxf. Geometry: rectangle 0,0–40,40; LINE80,0–180,100; short LINE85,95–87,95; CIRCLE240,50/R20. Original source stays immutable. Never Export, Apply, Save Quote or modify a database/source file during this task.

## Tasks

- [x] Snapshot HEAD/index, protected approvals/native binary, Mini CAD source/test pins, checkpoint/matrix bytes and current served bundle into debug_output/cad-mvp/draw-history-20261121/.
- [x] Native LINE: L/ribbon, start20,150, endpoint80,150, endpoint80,200; preview and cancel an extra candidate; preview-first Undo then local segment Undo; resume from surviving80,150 to120,180; empty Enter finishes with no additional entity. Inspect geometry in Properties. Exercise Undo with no remaining local segment to cancel its base, idle Redo, and cancel retaining committed geometry.
- [x] Native CIRCLE: center150,150, numeric radius12; second circle center210,150/circumference240,190 gives R50. For a retained center test zero,negative,NaN,Infinity,1e309 and1000001; each rejects without entity/history; accept a valid radius afterward. Cancel pending radius without commit. Exact valid upper boundary and tolerance covered automatically if native zoom makes it impractical.
- [x] Native complete edit sequence: LINE/CIRCLE/PLINE/RECTANG, Move, Copy, Delete; inspect known coordinates and counts; Undo all committed operations to clean source, Redo in order. Exercise toolbar and keyboard Delete, and Delete in the focused command field. Restore source geometry using Undo.
- [x] Native history branch: clean source → edit A → Undo → different edit B at the same depth; B is dirty, Redo unavailable; Undo B is clean, Redo B restores B. No-op/error/preview/cancel preserve the redo branch. Preserve source path and hash.
- [x] Add focused composed behavioral acceptance tests only where existing regressions do not prove these requirements. Keep real form/toolbar/keyboard/controller/store; mock native IO and canvas rendering only. Assert exact IDs,types,coordinates,styles,source/baseline and history transaction ordering, plus dirty/redo branch behavior. If a product defect appears, apply debugging/TDD and add the smallest repair before full tests,TypeScript/build and native retest of a new bundle.
- [x] Review inline; inspect saved guarded captures; write honest ordered ledger and report. Promote only fully evidenced bounded cases, retaining all original definitions/history. Prepend PROJECT_STATUS via Buffer.concat with original checkpoint bytes. Verify all hashes,scope,HTTP,links,counts and whitespace before claiming completion.

## Verification commands

From smart-cut-quote/: node node_modules/vitest/vitest.mjs run --configLoader native --maxWorkers=1 --testTimeout=15000 src/components/mini-cad/__tests__/drawHistory.test.tsx (new composed tests); then the full src/components/mini-cad/__tests__ suite, followed by node node_modules/typescript/bin/tsc --project tsconfig.json --noEmit. Build only if production changes require it; otherwise current file-session build remains explicitly historical evidence with unchanged pins/HTTP.

Computer input uses official cua_repl, fresh observe → action → observe. Existing scripts/cad-ui-capture.py is capture-only and must pass exact target,foreground,occlusion,DPI/hash guards; inspect actual saved PNGs. No custom input fallback. Preserve dirty workspace, no staging/commit,delete/reset,agents,security/license or frozen-package edits. Existing host is already user-authorized for disposable acceptance tests.

## Observed defect — CAD-DRAW-004

Native CIRCLE center120,230 followed by radius0 correctly retained six entities and its center, but displayed the generic XY/polar point error without the radius range. Trace: previewInput rejects the radius before radius() is called; submitInput uses its generic invalid-point branch. The existing radius() error already states the approved bounds. Repair only that error message for an active Circle with accepted center. Reusing radius() to validate here could commit valid data and merging both validators would broaden this repair; a contextual message is sufficient. This restores the approved useful radius-error contract and leaves numeric validation, input clearing and pointer-preview behavior unchanged.

- [x] Parameterized mounted regressions: invalid0,-1,1e-7,NaN,Infinity,1e309,1000001 after an accepted center and a valid radius preview. Assert useful radius range, no candidate/entity/history mutation, center and existing redo retained; valid12 afterward commits at that same center. Observe RED before changing session.ts.
- [x] Add only the contextual Circle error in session.submitInput; GREEN, full tests, TypeScript/build, additive deployment with index backup and retained old assets. Reload only after the disposable source is visibly clean; repeat the relevant Draw/history paths on the final bundle.

## Result

Bounded native Draw/history run completed with explicit parity limits. LINE/CIRCLE/HISTORY-04 PASS;10PASS/20NOT_RUN. Seven exposed edit transactions Undo/Redo and toolbar/keyboard/input Delete observed; HISTORY-01/DELETE-01 complete cases remain NOT_RUN because exact native UUIDs are not exposed. Mounted real-store tests prove exact entity identity/style/geometry parity.

CAD-DRAW-004 minimal message repair;7RED to7GREEN,6 new composed tests,169full tests/19files,TypeScript/build exit0. Source immutable; final4entities/0selected/clean,Selectidle,271%,Undo disabled/Redo enabled. All46fullcontracts/nativeDWG/productionSave gates unchanged. [Report](results/mini-cad-mvp/DRAW-HISTORY-2026-11-21.md). No next milestone started.
