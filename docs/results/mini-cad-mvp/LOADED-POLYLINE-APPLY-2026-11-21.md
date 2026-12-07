# Loaded Polyline: edit, export, reopen and quote Apply

Date: 2026-11-21. Result: **PASS for the bounded generated fixture**. Overall product remains **M2_DXF_SUBSET_PARTIAL**.

## Scope and runtime

Continued the approved loaded-polyline validation plan using the actual previously added rectangle/triangle DXF, not a recreated in-memory substitute. No product code changed in this task. Input used the official Computer Use plugin keyboard/set_value APIs; images used the existing guarded capture-only GDI adapter and were opened with view_image. Native screenshot/pointer/snap parity remains UNVERIFIED.

Task-owned SmartCut PID 1380, HWND 788222, client 1080×1857, DPI 96. Same foreground app, executable hash and capture guards were checked. Initial resumed capture rejected WINDOW_PARTLY_OFFSCREEN; official system-menu Maximize restored the window before capture. No guard was weakened. An earlier physical Escape stopped the prior phase immediately; only the user's explicit resume authorized this continuation. Older app windows 132434/67088 were untouched. No Save Quote/database action occurred.

## Actual observations

| Step | Result and evidence |
| --- | --- |
| Library source Open | Row3 rectangle → Mini CAD → inventory of original 2dcf source, 2 LWPOLYLINE → explicit Open. Quote ownership identifies the target and both sibling rows. |
| Whole-object Move | Rectangle translated (15,-10); first point (25,10), four vertices and closed flag retained. Triangle stayed at (100,0),(120,0),(120,30). |
| Copy/history/Delete | Copy @200,0 gave 3 entities; Undo/Redo reproduced 2/3. Delete removed the selected original rectangle, leaving copy and triangle; Undo/Redo/Undo restored membership. Undo Copy, Undo Move and Redo Move restored final 2-entity membership before export. |
| Export copy and standalone Open | Native managed 8ef copy audited independently; real Ctrl+O picker → inventory → explicit dirty-discard/Open produced clean 2-entity document with empty history. Standalone Open correctly cleared quote Apply ownership. |
| Quote Apply | Returned Library → original row3 source Open → Move (15,-10) → APPLY review. Review showed rectangle 30×40,1200mm² and triangle20×30,300mm²,Qty1 each. Apply returned to Library focused row3. |
| Library retention | Same four row summaries, names/order,4 selected,Qty1 each,total4,default resource controls and cut lengths383/63/140/86. Complete plate/disc/rectangle/triangle thumbnails visible. Translation preserves local thumbnail shape, so native coordinates are checked independently below. |
| Same-part reentry | Rectangle resumes clean 869d copy with first25,10 and original Undo history retained intentionally. This is resume evidence, not a fresh file reread. |
| Sibling native reread | Row4 triangle → inventory points to same869d copy → explicit Open reads2LWPOLYLINE; triangle selected3vertices,closed,first100,0; translated rectangle complete. Fresh Undo/Redo disabled. |

Actual rectangle vertices after edit: (25,10),(-5,10),(-5,-30),(25,-30). Area1200mm²; perimeter140mm. Triangle area300mm²; perimeter86.05551275464mm (Library rounded86). Sizes and areas agree with independent analytical geometry. UI history-count observations are retained in live-actions.json; all final coordinates are independently parsed from disk.

## Independent file audit

The standalone verify-native.cjs uses installed dxf-parser plus complete raw CRLF tag-pair comparison, without the production CAD reader/writer. Both actual outputs pass: exactly2closedLWPOLYLINE,AC1021,$INSUNITS4,handles20/21,layer0. Exactly8coordinate tag values of rectangle changed by the requested displacement; all other tag pairs, triangle, flags, handles and CRLF framing are identical to source. Export and Apply are byte-identical815-byte files at different create-only native paths.

| File | SHA-256 |
| --- | --- |
| Original 2dcfb230-ee8a-4344-a3e0-57b0fa4e9aac.dxf | 64625b489c4d9ac11f33b256d9b206d5b9404f5e2e7df2f0021141100fa81409 |
| Export 8ef52498-e2af-4981-8047-4e61444653be.dxf | 7db4b670930ebdff2e4639a65474e69b78bcc10bf2fd98faf7587c8087d2b7c1 |
| Apply 869d738c-105a-43fe-99fd-8d53686c7b60.dxf | 7db4b670930ebdff2e4639a65474e69b78bcc10bf2fd98faf7587c8087d2b7c1 |

Actual paths are under C:/Users/Kamira/AppData/Roaming/com.brand.smart-cut-quote/cad-parts/. Original2dcf, original plate/disc fixture, previous6b5 working copy, unrelated0482 working copy and exported8ef copy were rehashed unchanged.

## Evidence and preservation

Evidence root: [loaded-polyline-20261121](../../../debug_output/cad-mvp/loaded-polyline-20261121/).

- live-actions.json: observed UI states and official input sequence.
- visual-inspection.json and36PNG sidecars: image identity/hash,window metadata and actual visual observations; prior-phase inspections retained with provenance.
- actual-export-audit.json / actual-apply-audit.json and retained DXF bytes: independent complete geometry/raw audit.
- runtime-verification.json: source/native hashes, Library before/after summaries and immutable-file checks.
- Key images: 20261120T184807-9d28bf46.png (Move),20261120T185249-481dd126.png (standalone reread),20261121T030544-280a2257.png (Apply review),20261121T030558-811c76b4.png (Library),20261121T030643-b18ec9de.png (rectangle resume),20261121T030743-f594b469.png (sibling inventory),20261121T030759-1c7f6b12.png (native sibling reread).

No source fix was needed. Unit/build checks were not rerun for this evidence-only task. Historical111MiniCAD tests, final overlapping7case rerun,TypeScript/frontend build evidence remain in draw-20261121 and its report. This report's fresh checks are actual UI behavior, independent native-file audit and hashes.

Index,APPROVALS,9frozenSPEC,11boundedDraw source/test files,nativeEXE and main/nativeHEAD unchanged. Native worktree tracked state clean and nativeHEAD unmerged. No agents,staging,commit,installs,file deletion,security/license changes. Existing dirty workspace/index retained. No configured NotebookLM ID.

## Remaining limits and next task

Only straight zero-width WCSXY/mm admitted LWPOLYLINE with complete original multipart membership is covered. Actual non-default material/machine/operations,OS write/read failure injection,stale/topology failures,rectangle-with-hole and independent AutoCAD reopen still need live evidence. General topology remapping stays rejected. Pointer selection/window-crossing/snap/ghost behavior and full two-phase coordinate input remain unverified. No original MVP case or any of46full frozen contracts is promoted by this isolated fixture result. **Native loaded DWG transaction/production Save remains BLOCKED.**

Next bounded task: actual selection and snap/input acceptance with native pointer support recovery, then record real click/window/crossing selection,point preview,snap and cancellation against the existing spec. Keep any unavailable desktop transport explicitly UNVERIFIED and continue only supported test paths; do not treat keyboard evidence as pointer parity.
