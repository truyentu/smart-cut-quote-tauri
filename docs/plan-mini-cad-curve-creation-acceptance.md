# Mini CAD curve creation acceptance plan

> Execute sequentially with executing-plans and verification-before-completion. Existing runtime only; no agents, staging, commit, install, source changes or cleanup. Use computer-use through the supported Sky API.

**Goal:** Verify remaining locally observable ARC 3P and CIRCLE 2P/3P branches through the native UI, without promoting independent DWG/Save gates.

**Architecture:** Use a disposable scratch tab in the existing corrected MiniCAD window. Enter analytical points through the curve panel; inspect separate Preview, then Properties and full local IDs after Apply/Undo/Redo. Invalid input/Back/Cancel must preserve committed document/history. Never edit the retained source tab. Freeze prior packaging/source evidence and record every observation/action/error separately.

**Tech stack:** Existing native debug app/served frontend, official Sky window2 API, Node evidence helpers.

## Tasks

- [x] Snapshot status/matrices/master and prior resource-mapping verification/report/plan/ledger; fresh preservation checks. Record any runtime initialization reset. Select exactly one returned corrected window, capture current state and create a disposable tab through observed New.
- [x] ARC 3P: enter Start(10,0), Through(0,-10), invalid collinear End(-10,-20), then valid End(0,10). Verify invalid refusal retains two accepted points and removes stale preview; valid Preview shows center(0,0),R10, clockwise270deg. Commit one ARC, inspect local identity/nativeCCW90->0/sweep270; Undo/Redo retain exact geometry/ID. Check Back/Cancel/active Undo without an extra history record where observable.
- [x] CIRCLE 2P: endpoints(30,0),(50,0), invalid repeated endpoint first; valid preview center(40,0),R10. Commit/Undo/Redo and Properties/ID checks.
- [x] CIRCLE 3P: points(70,0),(60,10),(50,0) ->center(60,0),R10. Verify preview, one transaction and stable local ID on Undo/Redo. Check invalid collinear/repeated input and point-order or CCW ARC branch if feasible; scope any unobserved permutation explicitly.
- [x] Undo disposable transactions to clean, close scratch and inspect retained source tab/Redo. Audit source/config/native/protected/prior artifacts/matrices/status preservation; update report/status/master with only observed evidence. Original20PASS/10NOT_RUN/all46fullcontractsNOT_RUN remain unless every relevant criterion is proved.

## Evidence and verification

- Evidence: `debug_output/cad-mvp/curve-creation-20261122/`; report `docs/results/mini-cad-mvp/CURVE-CREATION-2026-11-22.md`.
- One observed input action per cell, followed by state refresh. Re-observe after uncertain input; never blindly replay a geometry mutation.
- Reuse the prior preservation audit read-only with its output redirected into this slice, preserving its original verification bytes. Add analytical UI/identity/history evidence checks to the slice audit. No broad suite/build rerun for unchanged product code.
- Native UI exposes local model identity and geometry; it does not prove DWG graph/private context or codec admission. Production/license/install and independent CAD gates remain open.

Outcome: bounded scratch CW270 ARC/CIRCLE2P/CIRCLE3P plus refusal/Back/Cancel/activeUndo/threeUndoRedo accepted. Optional CCW/reorder/boundary permutations remain explicitly unaccepted in the report; original matrices and external gates unchanged.
