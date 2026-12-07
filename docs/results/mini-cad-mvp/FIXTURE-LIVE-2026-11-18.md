# Mini CAD — generated fixtures and actual desktop test

2026-11-18. User requested agent-created DXF fixtures and agent-operated Computer Use testing. This run tests the existing product. It does not implement the proposed bounded loaded-DXF profile.

**Result:** scratch LINE/CIRCLE, numeric/relative input, ALL, Move, Copy, Escape, Ctrl+Z/Ctrl+Y, Fit and multipart Review→native DXF copy→Upload were observed. **Existing-file Mini CAD Open remains BLOCKED:** its Open/Export buttons are disabled; Upload→Edit DXF still opens legacy File Healing. That legacy result is not Mini CAD import acceptance.

## Fixture and runtime identity

- Generator: `scripts/create-mini-cad-test-fixtures.cjs`, independent of the product writer. Six create-only ASCII fixtures and manifest: `debug_output/cad-mvp/dxf-open-20261118/fixtures-verified/`.
- Main fixture: `01-plate-100x60-hole-r10.dxf`, AC1015, explicit mm, four LINE and one CIRCLE. SHA256 `39bca030d5ebb12e02f734c93dbd2c79f81963eb667d83b73f96bcab96645843`.
- Expected plate: 100×60 mm; center(50,30),R10; material area `6000−100π = 5685.84073464102 mm²`; cut length `320+20π = 382.8318530717959 mm`; two pierces.
- Other fixtures: open LINE, missing units, TEXT, bulged LWPOLYLINE and malformed framing. These are prepared for future Mini CAD admission tests; they were **not** opened in Mini CAD because Open is unavailable. Generated data does not establish AutoCAD interoperability.
- Product HEAD `07fe2eb96d5da297acdf2912cfef468302fcafa7` with preexisting dirty/untracked implementation. Existing retained bundle `index-CnZ9ulgP.js`; no rebuild or production change in this run.
- Native EXE SHA256 `7e71e922151c6ae6ea2de6d28417ded70c5f737ea2c2213d4cf5c943597e9593`.
- Fresh test session PID5076, official window197738, SmartCut exact executable/title. GDI client1080×1857,DPI96. Older windows263668/132352 retained. New session left on Upload with the original fixture and two generated CAD part rows; no Save Quote/database action.
- Official `@oai/sky` keyboard, `type_text` and `set_value` provided input. GDI helper was capture-only. Known native screenshot/coordinate failure was not retried. Filename UIA `set_value` returned unavailable cached element once; fresh state showed filename focus, then official `type_text` entered the path successfully. Ambiguous post-input states were reread without replaying mutations.

## Actual actions and bounded results

| Subcase | Observed result | Limit |
| --- | --- | --- |
| Upload file from disk | Native picker selected the fixture; UI showed100×60mm,5entities,1layer,No Issues; inspected rectangle and hole | Legacy quote import, not Mini CAD admission |
| Existing-file editor | Edit DXF opened File Healing,5entities; Esc returned without Save | Missing Mini CAD handoff, issue CAD-FILE-001 |
| Mini CAD Open/Export | Actual new /cad showed both buttons disabled | MVP-OPEN-01 BLOCKED, issue CAD-FILE-002 |
| New scratch | Upload→Vẽ part mới opened empty Drawing2,0entities | Does not cover all New/dirty replacement branches |
| LINE | `LINE;0,0;100,0;@0,60;@-100,0;0,0;Enter` created4segments; empty Enter ended | Local Undo/pointer branches not run |
| CIRCLE | Center50,30; radius−1 rejected without increasing4entities; radius10 committed fifth entity | Circumference-point/zero/nonfinite/limit branches not run |
| Selection/Move | ALL selected5; MOVE base0,0,target@10,20 committed whole set | ALL only; click/box/snap/cancel/no-op not tested |
| Move history | Ctrl+Z restored baseline position; Ctrl+Y restored40px right/80px up at4px/mm in inspected images | Exact session IDs/history internals not read through UI |
| Copy/history | COPY base0,0,target@150,0 produced10entities; Esc ended; Ctrl+Z→5;Ctrl+Y→10 | One placement; repeated placement and copy highlight contract remain open |
| Fit | FIT displayed both rectangle/hole parts together | Pan/wheel/resize not tested |
| Review | Two parts,each100×60mm,5685.841mm²,one hole | New scratch AC1021 path only |
| Native Add | Agent activated Add; real final+stage DXF created; Upload retained original fixture and added2part rows | No independent loaded-DXF Export/Reopen or existing-file Apply |
| Preview | Actual selected Part1 displayed100×60mm blue exterior/red hole | Part2 selection and Library route not tested |

The scratch drawing was **recreated through command input**, then edited. It was not loaded from the fixture into Mini CAD. Keeping that distinction prevents a false Open/round-trip acceptance claim.

## Actual output verification

Native output: `C:/Users/Kamira/AppData/Roaming/com.brand.smart-cut-quote/cad-parts/92cbf057-5a60-49f6-a19f-c4c58991f1ab.dxf`.

SHA256 `febb6d4b892cd92387e0ee9c6851f19d8b12e83b07611fa0655a4f00186dc492`. Final/stage bytes match. Direct disk parse using installed dxf-parser (also used by the app), plus separately specified numeric assertions (tolerance1e-7mm), confirmed every coordinate of8LINE+2CIRCLE,10unique handles,layer0,AC1021,INSUNITS4. This is not an independent CAD reader/interoperability check. Layer raw420 is10807234(`#a4e7c2`). Original moved plate bounds(10,20)→(110,80),circle(60,50),R10; copied plate bounds(160,20)→(260,80),circle(210,50),R10. All six fixture hashes remained unchanged.

Evidence root: `debug_output/cad-mvp/dxf-open-20261118/`. `live-actions.json` contains actual UI state/action observations; `native-output-verification.json` contains actual output data; `visual-inspections.json` records images opened by the agent, separately from the capture-only sidecars.

| Inspected PNG | Observation |
| --- | --- |
| `20261118T033406-320e990a.png` | Existing Mini CAD, Open/Export disabled; retained circle not edited |
| `20261118T034008-3a04e0a3.png` | Imported fixture and correct rectangle/hole preview |
| `20261118T034053-105dff43.png` | Legacy File Healing, not Mini CAD |
| `20261118T034551-d8a8a433.png` | Undo Move position |
| `20261118T034608-43cd46c6.png` | Redo Move position |
| `20261118T034731-dfd9322d.png` | Copy/Redo/Fit,10entities,2parts |
| `20261118T034936-89db8e0e.png` | Review two parts; Add focus |
| `20261118T035001-0749cab7.png` | Upload returned,2newrows,Part1hole preview |

## Remaining work and acceptance

Implement bounded raw inventory/Open→edit→verified Export copy→reopen from `docs/plan-mini-cad-dxf-open.md`, then wire existing quote-file edit/Apply separately. Prepared fixtures support subsequent tests. The old Upload actions column also clips at this1080px layout; keyboard reached Edit, but this main-UI layout issue was not changed in this test run.

M1_SCRATCH_PARTIAL remains. Startup case PASS; Open case BLOCKED; other28 complete cases remain NOT_RUN with added partial evidence. All46 complete approved contracts remain unaccepted. Native loaded DWG transaction/production Save remain BLOCKED. No agents,staging,commit,merge,install or deletion. Index,APPROVALS,nine frozen SPEC hashes and native EXE unchanged; native worktree clean/unmerged at `d694e51ff33e9fc8f19c6af00bd8b2ad194908ec`. Only fixture generator, evidence and documentation were added/updated. Earlier regression/build results remain historical; no fresh frontend build/test claim is made here.

Fresh verification: fixture generator rerun produced an identical manifest; five parseable fixtures and malformed rejection assertions PASS. Capture helper8/8guard tests PASS.15actual PNGs were opened and recorded. No production/frontend code changed,so no frontend rebuild was needed for this audit.
