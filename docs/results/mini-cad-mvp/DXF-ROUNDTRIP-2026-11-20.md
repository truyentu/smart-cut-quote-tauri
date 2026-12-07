# Mini CAD: bounded DXF edited round-trip

2026-11-20. **Implemented and observed:** Open DXF → inventory/confirmation → Move → Undo/Redo → Export copy → explicit Reopen copy. This completes the requested happy path for the generated flat LINE/CIRCLE fixture. Overall MVP remains **M2_DXF_SUBSET_PARTIAL**; full approved workflow acceptance and native DWG gates remain open.

## Implementation

Product changes were made on 2026-11-18; this continuation completed the live Reopen test and recorded evidence. Main HEAD remains `07fe2eb96d5da297acdf2912cfef468302fcafa7`; the tested product includes uncommitted changes, identified by [source/artifact hashes](../../../debug_output/cad-mvp/dxf-reopen-20261120/invariants.json).

- `dxfDocument.ts`: inventory raw tags before projection; strict eligibility; preserve source framing/resources, patch supported coordinates and file new entities with noncolliding handles.
- `dxfFileSession.ts`: retain source path/content SHA; recheck source before confirmation and before/after export; verify actual native copy/readback.
- `useCadFiles.ts` / `CadFileDialogs.tsx`: real picker, inventory and explicit dirty replacement; lock edits during async operations; guard stale/unmounted results.
- `workspaceSession.ts`, `session.ts`, `MiniCad.tsx` / CSS: loaded source/baseline/history, creation color follows source layer; Open/Export/Reopen buttons and commands. Export does not mark the source clean. Loaded-file quote Apply/Add remains disabled.

Admission is intentionally narrower than the planned MVP profile: ASCII up to 4 MiB, AC1015/AC1021, explicit `$INSUNITS=4`, exact HEADER/TABLES/empty BLOCKS/ENTITIES structure with audited minimal fields, flat WCS XY LINE/CIRCLE, visible/unlocked continuous layer0, limited ACI colors and audited AC1021 layer truecolor. Unknown headers/resources/properties, ownership/application graphs or other entity families reject the entire load. Empty/open drawings are separate from quote contour qualification. This does not establish general AutoCAD-file compatibility.

## Actual desktop observation

Reused the unchanged native debug EXE and the retained frontend bundle `index-DNbVn_Ty.js` / `index-DnGPnYcD.css`. Started task-local hidden server PID9272, 127.0.0.1:1420, via retained `dxf-implementation-20261118/serve-app.cjs`; root stays Smart Quote Dashboard, `/cad` is separate. Actual SmartCut PID10224/window67088, 1080×1857 client, DPI96. EXE SHA256 `7e71e922151c6ae6ea2de6d28417ded70c5f737ea2c2213d4cf5c943597e9593`.

1. Entered CAD from the actual Dashboard sidebar. Ctrl+O opened a real native picker; selected the previous verified DXF copy `d2ee1cc3-982b-47e9-9840-d5b8a12b5ab2.dxf`.
2. Inspected inventory AC1015/mm, 4 LINE + 1 CIRCLE. Confirmed Open. Drawing appeared on white layer0, clean source tab, 5 entities, no prior history.
3. Official command input: ALL → MOVE → base `0,0` → `@5,-5`. Dirty star appeared. Ctrl+Z restored clean state; Ctrl+Y restored edited state.
4. EXPORTCOPY created `c35b3055-6904-4a6d-a3ef-d73e85f000af.dxf` in the managed native `cad-parts` directory. Source tab stayed on d2ee with dirty star and Undo available. This implementation uses a generated managed path; a Save As destination picker was not tested or implemented here.
5. Activated the actual **Mở lại bản copy** button. Inventory showed 5 entities and an explicit dirty replacement warning. Chose **Bỏ thay đổi và mở**. New c35 source tab became clean, 5 entities, zero selected, Undo/Redo disabled.
6. Opened `04-plate-with-text.dxf` through the real picker. Inventory counted all 6 entities, including TEXT1; concrete unsupported-TEXT reason, only Keep current action, no Open. Dismissed; current c35 document retained.
7. Opened and canceled the native picker with official Escape. Same clean c35 source and 5 entities remained. Final actual image was captured and opened for inspection.

Input used official `@oai/sky` keyboard/set_value APIs. Images used the existing guarded capture-only GDI adapter. Native screenshot/pointer parity remains UNVERIFIED; no custom input transport or weakened guards. Geometry/white layer/rendering were visually inspected; individual entity inspector fields and mouse selection/snaps were not live-tested in this run.

## Independent actual-file verification

[Verifier](../../../debug_output/cad-mvp/dxf-reopen-20261120/verify-native.cjs) uses installed `dxf-parser` and an independent raw CRLF tag-pair audit, without production DXF reader/writer. [Result](../../../debug_output/cad-mvp/dxf-reopen-20261120/native-verification.json), [retained actual output](../../../debug_output/cad-mvp/dxf-reopen-20261120/native-output.dxf).

| File | SHA256 | Result |
| --- | --- | --- |
| Original generated fixture | `39bca030d5ebb12e02f734c93dbd2c79f81963eb667d83b73f96bcab96645843` | Unchanged |
| d2ee source copy | `891703294307ab835efb8a9c97a4459ebcf10bf08689d367ab9ce8b65fb1beec` | Unchanged; identical to retained Nov18 output |
| c35 new copy, 1001 bytes | `233f4d7a7b1e5901aa5be7f81cda24441d8b32f851dd9c7c4e40310d4d40ab86` | Verified actual native file |

Output has four rectangle LINEs joining (15,15), (115,15), (115,75), (15,75); CIRCLE center(65,45), R10; z0, handles20–24, layer0/ACI7 white, AC1015/mm. All noncoordinate raw tag records, ordering and CRLF framing equal the source; only supported coordinate values changed. Independent parsing does not constitute AutoCAD or native DWG interoperability acceptance.

## Verification and evidence

Fresh on Nov20: **33/33 tests PASS** across `dxfDocument`, `dxfFileSession`, `dxfOpenFlow`; exit0, zero failed. [Final JSON](../../../debug_output/cad-mvp/dxf-reopen-20261120/vitest-final.json). Covers raw rejection, Move/Copy/Delete/new serialization, source conflicts and IO corruption, dirty/source baseline, mounted inventory/reopen/cancel/unmount paths. Mocks do not prove all native failure branches.

Prior implementation session on Nov18 reported 78 relevant tests, TypeScript and frontend build passing (13448 modules, existing large-chunk/dynamic-import warnings). These broader checks were not rerun in this continuation; no product source changes were made during the Nov20 live completion. This report's fresh test claim is limited to the 33 tests above.

Evidence directory: `debug_output/cad-mvp/dxf-reopen-20261120/`.

| Inspected image | Observation |
| --- | --- |
| `20261120T154832-022eb901.png` | Original Smart Quote Dashboard |
| `20261120T155100-11077148.png` | Opened d2ee source, clean 5-entity drawing |
| `20261120T155309-96c40af2.png` | Edited/exported state; original source still dirty |
| `20261120T155335-78ba56e4.png` | Actual Reopen inventory and dirty discard warning |
| `20261120T155434-dc711bfe.png` | TEXT rejected before replacement |
| `20261120T155657-189b8563.png` | Final clean c35 copy after rejection and picker cancel |

Each image has identity/hash/DPI `.png.json` sidecar. [Action observations](../../../debug_output/cad-mvp/dxf-reopen-20261120/live-actions.json) retain official accessibility observations. [Visual inspection record](../../../debug_output/cad-mvp/dxf-reopen-20261120/visual-inspection.json) distinguishes captured metadata from actual model inspection.

Git index and APPROVALS hashes equal the preimplementation snapshot; all nine frozen SPEC hashes match the acceptance registry. Native worktree tracked status is clean at `d694e51ff33e9fc8f19c6af00bd8b2ad194908ec`, unmerged. No agents, staging, commit, deletion, install, security/license change or Save Quote/database action. Native loaded transaction/production Save remains **BLOCKED**.

## Acceptance boundary and next work

Startup, Open and Reopen case evidence passes for the exact tested generated LINE/CIRCLE fixture. Other combined cases keep NOT_RUN for their full assertions, with partial observations recorded. Export's managed create-only path is observed, but the planned destination-dialog/cancel/existing-target branches remain open. All46 full approved function contracts remain unaccepted; M1/M2 as a whole are not ready for release.

Remaining validation includes standalone empty/locked/hidden/application fixtures, broader malformed/units/resource live rejection, fault injection, mouse selection/window/crossing/snaps, other exposed history/edit branches and the wider planned ARC/straight-polyline profile. Immediate next product slice: existing quote-file → Mini CAD with explicit source/origin/part context → verified Apply to the intended quote working version → restored selected row and recomputed geometry/cost/nesting state. Keep legacy Healing separately accessible; preserve quote/source on cancel/error and handle multipart changes explicitly. Do not start native DWG Save as a prerequisite for this bridge.
