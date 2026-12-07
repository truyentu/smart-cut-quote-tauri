# Latest execution checkpoint — 2026-11-20

**Requested bounded Open → edit → Export copy → Reopen happy path is implemented and observed.** [Report](results/mini-cad-mvp/DXF-ROUNDTRIP-2026-11-20.md). Overall M2 remains partial; historical unchecked checklist below predates implementation and is retained unchanged.

| Task | Current evidence / remaining work |
| --- | --- |
| 1 | Partial: baseline snapshots and six deterministic fixtures exist; standalone empty/locked/hidden/application fixtures still pending (unit mutations cover several). |
| 2 | Raw-document implementation delivered,20tests pass; independent actual native file audit passes. Wider planned ARC/straight-polyline support and exhaustive resource/profile corpus remain open. |
| 3 | Source/session/IO implementation delivered,8tests pass; live dirty/Undo/Redo/source retention/reopen observed. Native fault-injection and broader route/failure branches remain open. |
| 4 | UI implementation delivered,5mounted tests pass; actual picker/inventory/dirty Reopen/TEXT rejection/picker cancel observed. Exhaustive picker/error/async branches still need live evidence. |
| 5 | Done for implementation slice: Nov18 reported78tests/TypeScript/Vite PASS. Fresh Nov20 rerun33focused tests PASS,exit0; no new product source changes. |
| 6 | Happy path complete via official keyboard and inspected GDI. All primitive coordinates checked independently on actual output; individual inspector fields/mouse selection/snaps not live-tested. Managed output path used; no Save As destination dialog. |
| 7 | Done: report,hashes,actual output,action log,inspected PNG sidecars,checkpoint/matrix updated. Index/APPROVALS/frozen SPEC/native tracked state preserved;tested app left visible. |

Next product task: separate existing quote-file handoff/verified Apply/return bridge, with explicit multipart/source identity. Continue outstanding acceptance branches; neither full planned MVP profile nor native DWG Save is accepted.

Historical plan follows byte-for-byte.

# Bounded DXF Open and live fixture test implementation plan

## Current checkpoint — fixture/live audit completed, M2 implementation pending

2026-11-18: [actual fixture test report](results/mini-cad-mvp/FIXTURE-LIVE-2026-11-18.md). Six fixtures created with independent checks and retained hashes. The real native picker imported the main fixture into Upload; Edit DXF opened legacy Healing. Mini CAD Open/Export are disabled. Scratch LINE/CIRCLE/Move/Copy/history/Fit and multipart Add were tested through actual Computer Use, with exact native output verification. The scratch geometry was recreated through command input; no loaded-file round-trip is claimed.

This turn completed the requested test audit of the existing app. Tasks2–4 below are the next implementation work; no proposed raw-document/session modules have been added. Task1 remains partial (empty/locked/hidden/application-data fixtures still needed); task6 only has legacy import and scratch evidence. Keep remaining checkboxes open. No product code or native gate changes.

2026-11-18. User approved creating local DXF fixtures and operating Mini CAD with Computer Use. Execute inline with writing-plans/executing-plans; preserve the dirty tree/index, frozen UI packages and native DWG worktree. No agents, commits or dependency installation.

**Goal:** Open a real DXF through the desktop picker, review its inventory, edit eligible geometry, export a verified create-only copy and reopen it in Mini CAD, with real keyboard/GDI evidence.

**Architecture:** Retain original path/bytes/SHA independently from the editable projection. A strict raw-tag scanner admits a deliberately small flat LINE/CIRCLE subset (AC1015 or AC1021, explicit mm, world XY, visible/unlocked layer0, continuous lines). Header/resources outside this subset, application data, ownership/dependency graphs, blocks and other entities reject the entire load with a concrete reason. This is an initial subset of M2, not acceptance of every family in the planned profile. Preserve source framing/resources; patch supported existing entity coordinates, retain unchanged entity records, serialize new supported entities with collision-free handles. Reuse existing native read_dxf_file and create_cad_part_copy, without changing native permissions/guards. Export writes a managed new copy, verifies actual bytes plus semantic inventory and checks source unchanged; it does not overwrite or change the source clean marker.

**Files:** `components/mini-cad/dxfDocument.ts` (raw inventory/projection/filing), `dxfFileSession.ts` (IO/hash/verified copy), `useCadFiles.ts` (picker/load/export lifecycle), `CadFileDialogs.tsx` (inventory/dirty confirmation), `workspaceSession.ts` (source ownership), `session.ts` (document creation color), `pages/MiniCad.tsx` (existing Open/export buttons and shortcuts), fixture generator and focused tests. Artifacts under `debug_output/cad-mvp/dxf-open-20261118/`.

- [ ] 1. Snapshot source/index/native/approval hashes. Create deterministic ASCII DXF fixtures independently of the production writer: plate100×60 with circle holeR10, open LINE, empty; missing units, TEXT, bulge, locked/hidden layer, application data, malformed framing. Store expected coordinates, counts, dimensions and analytic plate area6000−100π/cut length320+20π in a manifest; retain fixture hashes.
- [ ] 2. RED/GREEN raw-document tests: raw counts before projection, version/units and finite planar geometry, duplicate tags/handles, unknown headers/resources/sections, safe property defaults, unsupported entity rejection. Export Move/Copy/Delete/new entities with exact unmodified records and non-entity bytes; independent dxf-parser and raw assertions verify geometry/style/handles. Empty and open drawings may load/export; quote contour qualification stays separate.
- [ ] 3. RED/GREEN session/IO tests: clean source on load, document/history retained across routes, creation color follows layer0; source baseline dirty after edits and restored by Undo. Native persistence error/content corruption/source conflict leaves source/document/history/quote unchanged. Same source may be reopened only via explicit confirmation when dirty.
- [ ] 4. RED/GREEN mounted UI tests: picker cancellation/failure preserves old drawing; inventory confirmation precedes replacement; dirty discard confirmation is explicit; busy/inventory states prevent edits and stale async publication after unmount. Wire Ctrl+O/OPEN, existing ribbon Open, Export copy/EXPORTCOPY and explicit Reopen exported copy. Loaded files show source identity/inventory; quote Add stays disabled pending the separate existing-file bridge.
- [ ] 5. Run focused tests, relevant regressions, TypeScript and frontend build sequentially to avoid RAM pressure. Native binary can remain unchanged because both commands already exist. Inline review failure paths and source immutability.
- [ ] 6. Open a fresh task-owned native session with latest frontend. Use only official Computer Use input and guarded GDI capture-only. Open source through native picker, inspect inventory/geometry, select/move via commands, Undo/Redo, export/reopen and inspect exact native geometry fields. Exercise unsupported fixture and picker cancellation. Record unknown/blocked actions honestly; generated fixtures do not prove AutoCAD interoperability. Do not save quote/database.
- [ ] 7. Record source/output hashes, action log, inspected PNG/sidecars, case-level partial acceptance and remaining limits; prepend PROJECT_STATUS preserving historical bytes. Verify index/frozen specs/native worktree unchanged. Leave useful tested app visible.

Commands from `smart-cut-quote`: installed Node24 at `../../.tools/node-v24.22.3-win-x64/node.exe`; Vitest `node_modules/vitest/vitest.mjs run --configLoader native --maxWorkers=1 --testTimeout=15000 src/components/mini-cad/__tests__`; TypeScript `node_modules/typescript/bin/tsc --project tsconfig.json --noEmit`; Vite `node_modules/vite/bin/vite.js build --configLoader native --outDir ../debug_output/cad-mvp/dxf-open-20261118/frontend-dist --emptyOutDir false`.

Existing quote-file Apply and loaded DWG transactions/production Save remain separate, unaccepted work. Do not relabel the new-part AC1021 profile or the full planned AC1015 profile as accepted by these narrower fixture tests.
