# Thumbnail repair and bounded Polyline/Rectangle — 2026-11-21

Implemented the requested slice in the runnable SmartCut frontend. Library disc thumbnail clipping is fixed for the original fixture. Rectangle and straight open/closed Polyline now work in scratch drawings and the bounded DXF/quote pipeline. Actual desktop Export → Open and closed-part Add were observed. Overall remains **M2_DXF_SUBSET_PARTIAL**; native loaded DWG transaction/production Save remains **BLOCKED**.

[Plan](../../plan-mini-cad-polyline-rectangle.md) · [Acceptance](../../mini-cad-mvp-acceptance-matrix.json) · [Frozen Draw authority](../../approved/CAD-DRAW/B01/SPEC.md). Design approval does not imply complete runtime contract acceptance.

## Implementation

- Thumbnail root cause: DataGrid cell line-height is approximately147px. Inline canvas baseline alignment moved content below its64px overflow-hidden frame. Both PartThumbnail and DxfThumbnail now use block canvas layout, including loading states. Geometry fitting/scaling is unchanged. QCAD-PREVIEW-001 passes the original plate/disc Library fixture after repair.
- PL/PLINE/POLYLINE and ribbon Polyline buffer vertices outside document/history. U removes a buffered vertex; Enter/FINISH creates one open path; C/CLOSE creates one closed path without repeating the first vertex. Global Undo, Escape and tool switch abandon the buffer while retaining document history/redo. Invalid points retain accepted input.
- REC/RECTANG/RECTANGLE and ribbon Rectangle take opposite corners and create one closed four-vertex object. Both dimensions must exceed1e-7mm. Each finished path is one undo step; whole-object Move/Copy/Delete updates all vertices atomically.
- Shared path validator: finite WCS XY coordinates within ±1e6mm;2–1000 open or3–1000 closed vertices; no adjacent/closing duplicate edge. Straight zero-width only. Canvas has dashed transient outlines; inspector shows vertex count, closed flag and first point.
- Strict ASCII DXF admission extends LINE/CIRCLE to audited LWPOLYLINE. Repeated10/20 pairs, count90 and flags70(0/1) must agree. Nonzero bulge/width/elevation/thickness, unknown/private semantics and legacy POLYLINE graphs reject. No-op retains exact raw bytes; supported same-topology edits patch coordinate value offsets. Loaded count/closed-state changes reject. Canonical scratch output serializes one LWPOLYLINE per path; readback compares type, closedness and every vertex.
- Quote analysis uses virtual straight edges while retaining original object handles. Open/self-crossing/touching/duplicate/branching contours reject manufacturing qualification. Scratch serialization now uses the same admitted canonical writer so the actual Add file can reopen. Native readback and independent metadata checks remain in place. No general multipart topology remapping was added.

Production changes are limited to the two Viewer thumbnails, MiniCad page and mini-cad session/canvas/dialog/pathGeometry/dxfDocument/partDocument. Two new test files cover13cases. See source SHA256s in the runtime manifest.

## Automated verification

Evidence root: [draw-20261121](../../../debug_output/cad-mvp/draw-20261121/). All runs used installed Node24; no installs or native rebuild.

| Check | Actual result | Evidence |
| --- | --- | --- |
| Initial RED |12failed/1passed, expected missing Draw/codec behavior |red.json |
| Focused GREEN |37passed/0failed |green.json |
| Complete Mini CAD folder regressions |111passed/0failed |regressions.json |
| Strengthened cancellation assertions, final focused rerun |7passed/0failed; overlaps111, not additional distinct tests |final-draw.json |
| TypeScript noEmit |exit0 |runtime-verification.json |
| Frontend Vite build |exit0;72s,13423modules; existing chunk/import warnings |frontend-dist and runtime-verification.json |
| Scoped diff whitespace and inline review |PASS |runtime-verification.json |

Automated cases include transient/local/global undo and redo retention, Escape/switch cancellation, closed minimum, invalid/negative rectangle, ribbon+real command form, atomic path transforms/delete, strict malformed tags and readback, raw no-op/Move, rectangle+circle hole analytic area/perimeter/provenance, and quote rejection for invalid contours. Rendering layout is established by inspected native images, not jsdom.

## Actual desktop evidence

Task-owned SmartCut PID1380/window788222,1080×1857client,DPI96. Existing native executable retained. Official Computer Use keyboard/set_value provided input; guarded GDI was capture-only. Native pointer/screenshot parity remains UNVERIFIED. Actions and refreshed accessibility: live-actions.json. Inspected images and hashes: visual-inspection.json and individual sidecars.

| Workflow | Observed result | Inspected image |
| --- | --- | --- |
| Upload original plate-and-disc fixture → Library |Complete circle boundary and plate/hole thumbnail |20261120T180750-8a379a4a.png |
| REC10,20; invalid10,40; then@-30,-40 |Invalid corner rejected; one closed rectangle; CtrlZ/CtrlY restores whole object |20261120T180935-e6b7d615.png + action log |
| PL100,0→@20,0→@0,20→U→@0,30→C; PLINE150,0→@20,20→Enter |One closed triangle and one open diagonal;3total entities including rectangle |20261120T181225-4c94e734.png |
| EXPORTCOPY → actual native output |Independent installed dxf-parser confirms3LWPOLYLINE, correct flags/vertices/mm/handles |actual-export-audit.json |
| Undo open path → Review → Add |Rectangle1200mm²/perimeter140; triangle300mm²/perimeter86.0555; Library4rows total, new quantities1/1 |20261120T181421-36e1233c.png;20261120T181458-0b259e93.png |
| New Library rectangle → Mini CAD inventory → Open |Actual Add copy contains2LWPOLYLINE; selected rectangle4vertices/closedYes/first10,20; clean history |20261120T181545-9225f968.png;20261120T181615-bfd64cab.png |
| CtrlO → native picker actual export → inventory → Open |All3paths restored; clean source and disabled Undo/Redo |20261120T181717-92e0b860.png |
| On reopened source PLINE70,0→@0,20 → globalCtrlZ |Transient yellow segment disappears;3entities/clean/history unchanged |20261120T181939-2e057b4a.png;20261120T181951-534e5001.png |

Clean reopen and post-transient-Undo images have the same SHA256 cfb324a7c0fb68bd24eb16ea4daa6ffb115a332f4d7f397948f36626b0caafbf. This supports the specific visible-state assertion, not all internal-state contracts.

## Actual files and independent audit

Original generated fixture07-plate-and-disc.dxf SHA2562087390b962e7b2638a0e8b792f60b70cf3a5057ac6a312dc08204fe5e22ab3b is unchanged.

Export: native cad-parts/d5ffe7d0-7192-4687-aa40-7cb0a6c59fec.dxf; SHA256 **65313a461cd9f1458e2317b9f4d248af442476f3e4667302a72603e8315ef6f4**. Retained actual-export.dxf. AC1021/mm,layer0,handles20/21/22. Independent parser asserted:

- Closed rectangle:(10,20),(-20,20),(-20,-20),(10,-20).
- Closed triangle:(100,0),(120,0),(120,30).
- Open path:(150,0),(170,20).

Add: native cad-parts/2dcfb230-ee8a-4344-a3e0-57b0fa4e9aac.dxf; SHA256 **64625b489c4d9ac11f33b256d9b206d5b9404f5e2e7df2f0021141100fa81409**. Retained actual-add.dxf. Independently parsed as exactly the first two closed objects above. Full native paths and entities are in actual-export-audit.json and actual-add-audit.json. No Save Quote/database operation.

## Boundaries and remaining work

This completes the bounded requested implementation and tested keyboard flows. It does not accept the full frozen F-PLINE/F-RECTANG/F-DRAW-INPUT contracts: typed coordinates commit directly in this MVP; two-phase precision-input parity, pointer/snaps/rubber-band behavior and other unobserved branches remain open. Escape/tool switch and loaded path Move/Copy/Delete passed automated tests only. Rectangle+circle hole is automated evidence; live Add used separate rectangle and triangle. No independent AutoCAD reopen or native OS failure injection/non-default manufacturing-settings live test. Wider resources, curved/width polylines, legacy graphs and ARC are not admitted. Existing quote Apply still requires complete original/edited handle mapping and rejects unsupported topology remapping; this task did not live-certify polyline Apply.

Original MVP case states, all46full-contract runtime states, frozen SPEC hashes and approvals are unchanged. Next bounded validation: real loaded-polyline Move/Copy/Delete → verified Export/reopen and Library Apply with complete provenance, then remaining selection/snap/pointer acceptance when input support is reliable. No unrelated next feature started.

## Runtime and preservation

New bundle index-Dq8-e4Xy.js / index-DnGPnYcD.css published additively to existing task serverPID12884 at127.0.0.1:1420; old assets and prior index retained. New app left visible at the clean3entity export after transient cancellation. Older app instancesPID13332/window132434 andPID10224/window67088 retain their drafts untouched.

Main HEAD07fe2eb96d5da297acdf2912cfef468302fcafa7 and native HEADd694e51ff33e9fc8f19c6af00bd8b2ad194908ec retained; native tracked worktree clean/unmerged. Index SHA7722b3095bdeb330abeb2a3a025854f4304219082b4880453ca0b5338dd1cacd, APPROVALS SHA57c854cb7384e0e76ffe649c77fd175e37ed4c43092f5d5a4177487415aeac23 and native EXE SHA7e71e922151c6ae6ea2de6d28417ded70c5f737ea2c2213d4cf5c943597e9593 unchanged. Nine frozen SPECs, original fixture, prior6b5ecopy and unrelated0482copy hashes rechecked. Historical PROJECT_STATUS bytes retained as an exact suffix. Detailed manifest: runtime-verification.json.

No agents,staging,commit,installs,deletion,security/license changes or DWG gate promotion. Existing dirty workspace/index preserved. No configured NotebookLM notebook ID.
