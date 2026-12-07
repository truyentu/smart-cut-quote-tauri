# SmartCut quote/Library DB recheck - 2026-11-23

## Result

**PASS for the local licensed SQLite development profile.** The non-default flow completed through Library -> MiniCAD -> Apply -> restart/reload -> Calculate Quote -> Summary -> update quote. SQLite was read with `mode=ro`; no extra quote row was created and the source DXF hash stayed unchanged.

## Fixture and settings

- Client: `QA MiniCAD DB 20261123`
- Quote: `Q00001` / `quote_1795383912174`
- Fixture: `debug_output/cad-mvp/quote-db-acceptance-20261123/qa-quote-db-source.dxf`
- Source SHA-256: `39bca030d5ebb12e02f734c93dbd2c79f81963eb667d83b73f96bcab96645843`
- Non-default settings: quantity `7`, Aluminum / 5052 / 2 mm, operation `Bending`.
- Machine is not claimed as non-default because the diagnostic DB contains only one machine.

## Native flow observed

1. After restart, Library reopened `qa-quote-db-source.dxf` with the same quantity, material, grade, thickness, operation and part identity.
2. The first Apply used Review, Cancel, reopened Review and then Apply. Geometry readback kept 5 entities (4 LINE + 1 CIRCLE), translation `[10,20]`, and the source hash unchanged.
3. After restart/reload, the second Apply used the same row. SQLite kept `quoteCount=1`, the same `partId`, `editVersion=2`, and no duplicate.
4. `CALCULATE QUOTE` completed batch `Aluminum-5052-2mm`: 7 placements, utilization `11.2826%`, fabrication cost `34 VND` in Library.
5. Summary displayed fabrication `34 VND`, material `20 VND`, subtotal `54 VND`, tax `5 VND`, grand total `60 VND` (exact DB value: `59.79`). `UPDATE & EXPORT PDF` updated the quote; Save As was deliberately canceled after the DB save and the UI reported `PDF export was cancelled`.

## SQLite readback (read-only)

Evidence JSON: `debug_output/cad-mvp/quote-db-acceptance-20261123/quote-db-recheck-20261123.json`

- Active quote rows: `1`
- Quote/client identity: `Q00001`, `quote_1795383912174`, `QA MiniCAD DB 20261123`
- Part identity: `file-1795383709865-yevcupt7s`; row count `1`
- Settings: quantity `7`, Aluminum / 5052 / `2`, `Bending`
- Revision: `editVersion=2`
- Geometry: exterior 4 points, 1 hole, bounding box `100 x 60 mm`
- Nesting: `itemsPlaced=7`, `placements=7`, strip `62.0422 x 6000 mm`, SVG persisted
- Summary: fabrication `34.25`, material `20.10`, subtotal `54.35`, tax `5.44`, total `59.79`

## Automated evidence

- Quote/Library/nesting/persistence focused run: **6 files / 30 tests PASS**, `integration-green.log`.
- Full MiniCAD single-worker run: **44 files / 528 tests PASS**, `minicad-full.log`.
- TypeScript `tsc --noEmit`: PASS, `typecheck.log`.
- `npm run build:plain`: PASS, `build.log` (Vite only reported a large-chunk warning).
- License rate-limit regression: 2 tests PASS, `license-rate-green.log`.

Stale document/revision, disk/write/readback failure, incomplete mapping and duplicate-row guards remain covered by `quoteApply`, `quoteBridge`, `quoteAdd`, `newPartFlow` and persistence tests. This native run used the supported LINE/CIRCLE fixture. Unsupported ARC/layer/style inputs remain refused by the DXF profile and are not evidence of native DWG acceptance.

## Gate status

Task 8 is **PASS for the local licensed SQLite profile**. Native DWG preservation/AUDIT, production signing/clean-machine and unsupported native input branches remain `BLOCKED`/`NOT_RUN`.
