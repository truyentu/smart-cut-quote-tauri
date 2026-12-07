# MiniCAD Context / Styles / Native Graph Acceptance Plan

> Execute sequentially in the existing authorized session using executing-plans and verification-before-completion. No agents, commits, staging, cleanup, credentials or release-policy changes. Existing dirty working tree and native worktree are retained.

**Goal:** Replace broad remaining-contract labels with individually evidenced cases across context/tolerance, ByBlock/xref, native internal graph, external DWG/AUDIT and production admission.

**Architecture:** Exercise the actual Windows client through public UI, use disposable DXF fixtures and create-only exports, then inspect disk independently. Use the existing isolated Rust DocumentSession/graph tests for internal native behavior. Keep its loaded-DWG refusal profile unchanged until preservation admission is proven.

**Tech Stack:** Tauri/WebView, TypeScript/Vitest, Python Cargo wrapper, isolated Rust cad-p0, official Computer Use sky API, independent dxf-parser/raw DXF records.

## 1. Baseline and case ledger

- [x] Create unique evidence directory and pin input fixtures, relevant product code, existing native worktree status and application executable.
- [x] Create a row for every case below, with native UI versus automated/harness evidence separated. A passing refusal is not editing support. Missing external prerequisites remain BLOCKED with a specific dependency.

## 2. Context and tolerance

- [x] CTX-01: valid Transform Preview, selection change, stale Apply disabled; geometry/count unchanged.
- [x] CTX-02: pending curve point/candidate, tab switch and return; no commit or reused candidate.
- [x] CTX-03: staged General Properties, selection change; staged value discarded, no partial write.
- [x] CTX-04: Undo while editable input has focus; distinguish text Undo, preview cancellation and document Undo with toolbar control.
- [x] CTX-05: modal manager/input guards and cancellation preserve document/history.
- [x] TOL-01: ARC near-collinear altitude below absolute guard refuses while accepted points remain; correction above guard previews/commits.
- [x] TOL-02: Circle3P near-collinear guard below/above threshold, with bounded center/radius; independent disk readback for committed tiny values.
- [x] TOL-03: translated small geometry far from WCS origin, and coordinate/radius limits; run existing geometry tests and native cases where exposed.
- [x] Run full existing MiniCAD regression suite once. Existing tests include stale map/layer/selection guards and tolerance permutations. Add/fix code only for demonstrated defects, using systematic-debugging and TDD.

Files inspected: `smart-cut-quote/src/components/mini-cad/{session,curveGeometry,transformController,layerController,workspaceSession,dxfDocument,dxfStyles}.ts`, related existing `__tests__/*`, and `smart-cut-quote/src/pages/MiniCad.tsx`.

## 3. ByBlock and xref

- [x] BYB-01: native Open fixture with raw color/linetype/lineweight ByBlock; inspect UI without flattening.
- [x] BYB-02: edit another supported field; Preview/Apply/Undo/Redo and export/reopen preserve untouched ByBlock tokens.
- [x] BYB-03: new ByBlock assignment unavailable, existing ByBlock preserved; verify UI and existing runtime tests separately.
- [x] XRF-01: xref layer name/flags rejected at native Open without replacing active document/history.
- [x] XRF-02: existing runtime/model whole-set xref guard and writer pre-I/O refusal; record as automated evidence, not native editing.
- [x] Independently parse native exports, compare raw DXF style codes, handles and geometry; verify source hashes unchanged.

## 4. Native internal graph

- [x] GR-01: generated native document full-snapshot Undo/Redo and saved-state identity.
- [x] GR-02: batch failure/cross-session/stale epoch/no-op/redo invariants.
- [x] GR-03: owner membership and reference identity restored after Delete/Undo.
- [x] GR-04: loaded DWG and unknown references refused by existing draft profile.
- [x] GR-05: reference graph/raw-record preservation tests, unchanged isolated worktree after run.

Run from `.worktrees/cad-p0`: existing `python scripts/cad-p0.py test --manifest-path crates/cad-p0/Cargo.toml --locked --offline` with focused `--test` targets discovered from current files, `-- --test-threads=1`. The wrapper selects cached toolchain/target and one build job. Do not execute report generators over retained results, change admission policy or enable loaded native Save.

## 5. External DWG/AUDIT and production gates

- [x] DWG-01: inspect actual independent evaluator availability; report app/version or specific missing prerequisite.
- [x] DWG-02: inspect provenance/corpus group inventory; list missing specimen groups.
- [ ] DWG-03: original/open-save-reopen/AUDIT/independent geometry, resource and graph comparison only if evaluator and licensed corpus exist.
- [x] PROD-01: presence-only prerequisite check (never emit keys/tokens/certificate secrets).
- [x] PROD-02: production guard preflight and existing Authenticode status; no fake production config or policy bypass.
- [ ] PROD-03: signed package plus clean-machine install/restart/runtime acceptance only if signer/service/independent target exist.

## 6. Evidence reconciliation

- [x] Final report and machine-readable case ledger with per-case result, evidence layer, exact gap and next dependency.
- [x] Update project status and completion/native gate ledgers; preserve older results and aggregate full-contract counts unless their entire criteria are actually fulfilled.
- [x] Retain unsaved app sessions and source files; final source/hash and native worktree checks. No source overwrite, cleanup, staging or commit.


## Execution checkpoint — 2026-11-23

Local phases1–4 and phase5 preflight complete; final reconciliation complete. See [report](results/mini-cad-mvp/CONTEXT-STYLE-GRAPH-2026-11-23.md) and [70-case ledger](results/mini-cad-mvp/CONTEXT-STYLE-GRAPH-CASE-LEDGER-2026-11-23.md).54 PASS/1 LIMITATION/15 BLOCKED. Unchecked conditional external execution steps remain blocked: no independent CAD evaluator, incomplete corpus, no production signer/service/clean machine. Native internal tests are isolated generated-profile evidence; loaded graph/Save integration is not promoted. Styled Export resource handles regenerate. All7 pinned files and native tracked worktree unchanged; dirty sessions retained. No product fix was needed.
