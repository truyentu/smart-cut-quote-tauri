# Mini CAD Layers/Properties runtime

Execute inline; no agents, staging, commits, destructive cleanup, installs, native rebuild, source DXF writes or frozen package edits. Current request plus approved CAD-LAYERS-PROPERTIES B01 authorizes this implementation. Keep existing dirty workspace and approved shell.

## Design and authority

[Frozen SPEC](approved/CAD-LAYERS-PROPERTIES/B01/SPEC.md) and APPROVALS registry govern the seven contracts. Existing PROPOSED text is historical, not a new approval gate. Floating Layer Manager, compact right Properties, explicit Apply/Cancel and immediate flag transactions retain the approved design. Geometry stays read-only in Properties. No advanced layers/block/xref engine.

Use Mini CAD-local immutable layer/default/current metadata associated with each entity Map snapshot. ScratchCommand carries the metadata across cloned Maps, including existing Draw/Modify Undo/Redo; no shared Healing/core store change. IDs are stable, entity.layer references layer ID, names are display fields. Metadata participates in dirty and stale-result checks. Native persistence lacks layer/style round-trip, so Export/quote persistence rejects changed layer metadata/style before IO rather than silently dropping it; existing admitted profile remains usable after Undo. Loaded DXF raw style reconstruction remains outside this slice.

Alternatives: extending shared core Zustand/types would affect repair editor; a second mutable store would split history and notification ownership. Snapshot-associated metadata keeps one existing atomic entities/history update and workspace retention. Public model helpers: `getLayerDocument(map)`, `bindLayerDocument(map,doc)`, `copyLayerMap(map)`, `layerIsDirty(map)`, `effectiveEntity(entity,doc)`, `assertLayerPersistence(map)`. Controller commits `(name,afterMap)` through existing ScratchCommand.

Initial legacy colors remain explicit; assigning ByLayer opts into dynamic layer style. ByBlock existing values display/preserve, new assignment rejected. Palette/preloaded Continuous/Dashed and weights0/.13/.25/.50/1mm only; dash/lineweight display approximate, no plotting claim. Layer visibility combines entity flag with independent on/frozen flags; lock allows inspection and rejects every write of a mixed set. Current only local/on/thawed/unlocked; current changes never reassign selection. Newly created objects use current layer/future defaults, verified explicitly as bounded integration beyond the old design fixture's nonintegrated Draw demo.

## Tasks

- [x] Save source/checkpoint/matrix/deployment backups, HEAD/index and15 protected pins in `debug_output/cad-mvp/layers-properties-20261121/`.
- [x] Add model regressions before `layerDocument.ts`: trimmed unique names/forbidden chars, stable IDs/rename/delete guards, independent flags/current eligibility, raw/effective ByLayer/ByBlock, all-or-nothing style edits, metadata clone/dirty and persistence guard. Observe RED then GREEN.
- [x] Add real form/session/store regressions before controller/UI integration: manager LA/LAYER, create/edit/cancel/delete modal, current/default/common mixed properties, stale selection/Map, Undo pending first/Redo refusal/no-op branch preservation, composed Draw/Modify metadata history, hidden/locked selection/write behavior.
- [x] Implement `layerController.ts`, `LayerManager.tsx`, `GeneralProperties.tsx`; wire session/current toolbar/rail/dirty/context/keyboard/modal guards. Add snapshot helpers to ScratchCommand and workspace dirty, persistence checks before existing IO. Do not alter frozen SPEC or native backend.
- [x] Add canvas regressions for layer visibility, locked inspection/fade and ByLayer color/dash/weight resolution before local `CadEntityView.tsx` renderer; preserve raw Modify style and reject locked targets, hidden finite boundaries/snap/region selection.
- [x] Run focused and full Mini CAD tests, TypeScript and Vite build using guarded log outputs. Review exact task-baseline diffs inline; retain all failures. No agents.
- [x] Deploy frontend additively on existing1420server, retain old assets/index backup/native EXE. Reload only clean disposable SmartCut target; official CUA input for bounded manager/properties/flags/current/Draw/history. Save/inspect guarded captures; no Export/Apply/database/source write.
- [x] Record report, ordered observations, inspection/review/test/deployment evidence. Append bounded matrix function evidence without promoting unseen full contracts; prepend checkpoint with exact historical suffix via Buffer.concat. Fresh hashes/HTTP/docs/counts/whitespace verification; stop after this task.

## Validation commands

From `smart-cut-quote/`: `node node_modules/vitest/vitest.mjs run --configLoader native --maxWorkers=1 --testTimeout=15000 src/components/mini-cad/__tests__/layerDocument.test.ts`, corresponding `layersRuntime.test.tsx`/`layersCanvas.test.tsx`; full `src/components/mini-cad/__tests__`. TypeScript `node node_modules/typescript/bin/tsc --project tsconfig.json --noEmit`; build `node node_modules/vite/bin/vite.js build --configLoader native --outDir ../debug_output/cad-mvp/layers-properties-20261121/frontend-dist --emptyOutDir false`.

Example invariant: create CUT -> current stays0; set current CUT -> selection membership unchanged; hide CUT rejects until current0; hide noncurrent CUT prunes selection but preserves raw entities; Undo restores exact layer IDs/flags/styles. Stage mixed selection color=ByLayer -> no mutation before Apply; mixed lock/unsupported destination rejects whole batch; Undo staged fields first then one document transaction. Confirm delete only empty/noncurrent/unreserved/local and block unrelated actions until confirmation/cancel.

## Acceptance limits

WCS XY mm, supported flat LINE/CIRCLE/POLYLINE. Existing unknown/ByBlock style remains opaque; no new ByBlock assignments. Layer0/Defpoints protect name/deletion; xref read-only; native xref/block/ellipse inventory not admitted by current file reader and therefore automated-only where representable. Native opaque UUIDs, loaded document graph/revision ownership, advanced layers/properties, production Save/DWG and plotting retain gates. Current30MVP cases/46full contracts must retain original definitions; partial evidence cannot promote complete contracts.

## Result

Implemented bounded local runtime and recorded [report](results/mini-cad-mvp/LAYERS-PROPERTIES-2026-11-21.md). Model32/runtime13/canvas5 =50new tests; full276tests25files, TypeScript and frontend build PASS. Native create/current/rename/selectedProperties/ByLayer/flags/Draw and12transaction UndoRedo verified on generated AC1015/mm fixture. Mixed/defaults/delete modal/ByBlock/xref/opaque identity claims are automated-only. Final original6clean/current0/one layer; source immutable. CSS-only CAD-LP-001 responsiveness repaired/rebuilt/native-retested after suite. Original30cases unchanged10PASS/20NOT_RUN; all46fullcontracts remainNOT_RUN; nativeDWG/productionSave BLOCKED. No next milestone started.
