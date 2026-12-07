# Mini CAD curve direction and limits acceptance plan

> Execute inline with executing-plans, computer-use and verification-before-completion. No agents, staging, commits, installation, cleanup or source/baseline edits. Product fixes require an observed defect and a separate RED/GREEN slice.

**Goal:** Close observable gaps in native ARC direction, CIRCLE3P ordering and curve range refusal/maximum-radius behavior.

**Architecture:** Use another disposable scratch in corrected native HWND4195862. Keep source tab and all previous artifacts pinned. Inspect exact local UUIDs and Properties; candidates remain separate from committed history. Reuse prior resource-map preservation audit with output redirected to the new evidence directory; pin all intervening curve evidence.

**Tech stack:** Existing native app and served frontend, supported Sky window2 API, Node evidence helpers.

## Steps

- [x] Pin current status/matrices/master, application/config/protected inputs, prior curve verification/docs/ledger/actions/images and packaging audit. Select one returned corrected window and create clean scratch.
- [x] ARC CCWmajor Start10,0/Through0,10/End0,-10: Preview center0,0/R10/CCW270; Accept creates one ARC with native0->270/sweep270. Inspect local UUID/geometry/style; Undo/Redo retained.
- [x] Reordered CIRCLE3P50,0/70,0/60,10: Preview and committed center60,0/R10, matching preceding70,0/60,10/50,0 example. Inspect full local UUID and one transaction.
- [x] CIRCLE2P: start-1000000,-1000000; reject endpoint1000000,1000000 because computed radius exceeds1e6 even though input coordinates are in range. Reject endpoint1000001,0. Back clears candidate then accepted point without commit. Re-enter start-1000000,0/end1000000,0; Preview and committed center0,0/R1000000 accepted. Inspect Properties/UUID.
- [x] Undo/Redo committed transactions with same IDs/geometry; undo scratch to emptyclean and close. Verify source clean/Redo retained, audit hashes/ledgers/images and append checkpoint/report. Retain20PASS/10NOT_RUN/all46fullcontractsNOT_RUN and independentDWG/Save/install/license gates unless separately proven. Lower-radius/altitude thresholds and remaining numerical permutations stay unaccepted here.

Evidence: `debug_output/cad-mvp/curve-direction-limits-20261122/`. Report: `docs/results/mini-cad-mvp/CURVE-DIRECTION-LIMITS-2026-11-22.md`. One observed UI input per cell then fresh state, reobserve AX lag before dependent actions. Main verification: `node debug_output/cad-mvp/curve-direction-limits-20261122/audit.cjs --docs`.
