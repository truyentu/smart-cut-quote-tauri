# DXF export/reopen recheck — 2026-11-23

Status: **PASS — native publication, reopen and readback verified; local contracts PASS**.

Computer Use is healthy and targetable. The official `cua.getState()` inventory returned the licensed MiniCAD dev client, and window `131194` was selected from the returned inventory. The source tab and export tab were both observed in the same native session; no stale handle was reused.

Native acceptance evidence:

- Source: `debug_output/cad-mvp/dxf-open-20261118/fixtures-verified/01-plate-100x60-hole-r10.dxf`.
- Export destination: `debug_output/cad-mvp/license-diagnostic-20261123/export-recheck-20261123.dxf`.
- UI result: `Đã xuất và kiểm tra`.
- Source inventory: AC1015, mm, 5 entities (`LINE: 4`, `CIRCLE: 1`), layer `0`.
- Reopened export inventory: 5 entities; `ALL` selected all 5; current layer `0`; linetype `ByLayer`; effective color `#ffffff`.
- Source tab remained open and was not overwritten.

Filesystem readback confirms exact preservation. Source and export are byte-identical, both SHA-256 `39BCA030D5EBB12E02F734C93DBD2C79F81963EB667D83B73F96BCAB96645843`; entity count/type counts, LINE/CIRCLE geometry, layer table and color/linetype/lineweight fields all compare equal. Full structured evidence is in `debug_output/cad-mvp/license-diagnostic-20261123/dxf-publication-recheck-20261123.json`.

The local export/readback contracts were rerun:

- `dxfDocument.test.ts`
- `dxfOpenFlow.test.tsx`
- `exportClose.test.tsx`
- `exportCloseUi.test.tsx`

Result: **4 test files, 39 tests, all PASS** (`vitest 4.1.1`, exit 0). This promotes the DXF publication gate for the licensed diagnostic profile. Save/Save As remains a separate blocked capability; production, DWG/AUDIT and clean-machine gates remain open.
