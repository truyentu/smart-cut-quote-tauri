# Quote file → Mini CAD → Apply to the intended part

2026-11-20. Implemented the Upload/Part Library row bridge and completed **Upload → Mini CAD → Move → Undo/Redo → review → Apply → Upload selected row/Preview** in the real native app. Apply creates and verifies a new managed DXF working copy, then updates the intended quote rows. The original file is retained. This is a bounded DXF MVP slice; overall status remains **M2_DXF_SUBSET_PARTIAL**.

[Plan](../../plan-mini-cad-quote-apply.md) · [Acceptance matrix](../../mini-cad-mvp-acceptance-matrix.json) · [Evidence directory](../../../debug_output/cad-mvp/quote-apply-20261120/).

## Result and behavior

- Upload and Part Library each have a separate **Mini CAD** row action. **DXF Healing (legacy)** remains separately accessible. Main Smart Quote Dashboard/stepper stays separate from `/cad`.
- Row entry carries an opaque handoff ID plus an in-memory snapshot of draft, origin route, selected row, source group and settings. The source opens through raw inventory and explicit confirmation, without asking the user to select the file again. Existing dirty CAD/context is retained until confirmation.
- Mini CAD opens the whole source and selects the chosen part's entities. Back retains the document/history and returns to the selected origin row. Same-target reentry resumes edits; a confirmed standalone Open/New clears Apply ownership.
- **Kiểm tra thay đổi** / `APPLY` reviews the affected rows and their geometry/quantity. **Apply vào báo giá** uses the existing native create-only write/readback service before one synchronous quote-store mutation. No source overwrite or database Save Quote.
- A single non-multipart row requires exactly one qualified closed part. Multipart requires complete, disjoint handle-membership proofs for both original and edited drawings; row order/partIndex is never used as identity. Missing, ambiguous or changed multipart memberships/split/merge reject Apply and retain Export copy as an alternative. General topology remapping remains open.
- Stable row IDs, row order, selection, quantity, material, machine, operations and markup are preserved. Geometry, polygons, dimensions, area, cut length, pierce/hole metadata and editVersion are refreshed. Stale thumbnail/cost data, analysis cache, nesting and summary/material-cost results are invalidated for recalculation.
- Draft/group/settings/source/drawing and UI lifetime are checked before IO and again before publication. An already completed identical request is idempotent. A canceled/error/stale request cannot publish; a verified but unpublished working copy may remain on disk.
- Successful Apply rebases the retained CAD source/baseline to the verified working copy while retaining Undo history.

## Actual desktop test

Fresh task-owned SmartCut PID13332/window132434, client1080×1857/DPI96, unchanged native EXE SHA256 `7e71e922151c6ae6ea2de6d28417ded70c5f737ea2c2213d4cf5c943597e9593`. New frontend `index-Dcz7cj55.js` / `index-DnGPnYcD.css` served by task-local hidden Node PID12884 on127.0.0.1:1420. Older SmartCut PID10224/window67088 was retained without interaction. Main HEAD `07fe2eb96d5da297acdf2912cfef468302fcafa7`; tested sources include uncommitted work, identified in the final evidence manifest.

1. Started on the real Dashboard, entered Upload, and used the real Windows picker to load generated `01-plate-100x60-hole-r10.dxf`. Upload showed one selected row,100×60mm,5entities,No Issues and the plate/hole Preview.
2. Activated that row's **Mini CAD** action, separate from Healing. Correct source inventory appeared directly: AC1015/mm,4LINE+1CIRCLE. Confirmed Open. CAD displayed the quote-edit context and5selected entities.
3. Entered `MOVE`,base `0,0`,delta `@10,20`. Ctrl+Z restored clean state and disabled review; Ctrl+Y restored the edit and enabled review.
4. Entered `APPLY`. Review identified the original filename,1part,5entities,100×60mm,5685.841mm² and Qty1.
5. Activated **Apply vào báo giá**. App returned to `/upload` with the same selected single row and filename, new managed working-copy path,5entities,100×60mm,No Issues and the correct rendered Preview. No database Save Quote.
6. Entered `/library`; official accessibility observation showed the same filename,100×60mm,cut length383mm,Qty1 and one selected row. A second Library edit/Apply was **not completed**: runtime reported user input, a fresh observation showed the window restored, and capture guard blocked `TARGET_NOT_FOREGROUND`. No input was replayed and no capture guard was weakened. Library end-to-end Apply therefore remains NOT_RUN; this entry observation is partial evidence only.

Input used official `@oai/sky` keyboard/set_value APIs. Images used the existing guarded **capture-only** GDI adapter. Native screenshot/pointer parity remains UNVERIFIED. All inspected images have identity/hash/DPI sidecars; [action observations](../../../debug_output/cad-mvp/quote-apply-20261120/live-actions.json) and [visual inspection record](../../../debug_output/cad-mvp/quote-apply-20261120/visual-inspection.json) distinguish actual inspection from capture success.

| Inspected image | Observation |
| --- | --- |
| `20261120T162531-66005fac.png` | Main Smart Quote Dashboard |
| `20261120T162901-88b22160.png` | Original uploaded plate row and Preview |
| `20261120T162923-aa1a4870.png` | Separate Mini CAD and legacy Healing actions |
| `20261120T162946-024fc880.png` | Correct quote-file inventory before confirmed Open |
| `20261120T163204-4adf4d0e.png` | Actual Apply review with file/geometry/quantity |
| `20261120T163225-620253bb.png` | Successful Apply return, new0482copy and Preview |
| `20261120T163545-cabe03de.png` | Selected Upload row retained before Library navigation |

## Independent disk verification

[Verifier](../../../debug_output/cad-mvp/quote-apply-20261120/verify-native.cjs) reads the actual native output with installed `dxf-parser` and a separate raw CRLF tag-pair audit; no production CAD reader/writer is used. [Result](../../../debug_output/cad-mvp/quote-apply-20261120/native-verification.json) · [retained exact output](../../../debug_output/cad-mvp/quote-apply-20261120/native-output.dxf).

| File | SHA256 | Result |
| --- | --- | --- |
| Original generated fixture | `39bca030d5ebb12e02f734c93dbd2c79f81963eb667d83b73f96bcab96645843` | Unchanged |
| Native `0482cd29-c509-4732-a706-2c5734143da2.dxf`,1001bytes | `891703294307ab835efb8a9c97a4459ebcf10bf08689d367ab9ce8b65fb1beec` | Verified actual Apply output |

Output rectangle corners(10,20),(110,20),(110,80),(10,80),circle center(60,50),R10,z0,handles20–24,layer0/ACI7 white,AC1015/mm. Every noncoordinate raw record,ordering and CRLF framing matches the original fixture. Independent parsing does not establish general AutoCAD or native DWG interoperability.

## Automated verification and source review

All checks below ran in this implementation task using installed Node24; no dependencies installed or native rebuild required. Product sources were unchanged after the successful final build.

| Check | Evidence | Result |
| --- | --- | --- |
| Full Mini CAD suite before the final resume regression was added | `tests-final.json` | 97passed/13files,0failed |
| Current broad regressions excluding4slow Library/Preview cases | `regressions.json` | 94passed,0failed |
| Current quote Apply/mounted UI tests,including final resume regression | `apply-final.json` | 20passed,0failed |
| TypeScript `tsc --project tsconfig.json --noEmit` | `verification.json` | exit0 |
| Vite frontend build | `build.log` | exit0,1m37s; existing large-chunk/dynamic-import warnings |
| Independent actual-file verifier | `native-verification.json` | exit0 |
| Scoped Git whitespace/invariant checks | `invariants.json` | PASS |

There are **98 distinct passing tests across these overlapping runs**, not one98-test invocation. Native mocked failure tests do not prove all actual OS failure branches. Existing Library return test emits a React act warning. No further broad rerun was needed after product source/build stopped changing.

New tests cover stable row identity/settings/order,unrelated duplicate uploads,multipart reorder/sibling preservation,ambiguous/missing mapping,stale draft/settings/drawing/source,IO/readback failures,idempotent retry,derived invalidation,dirty confirmation,Back/resume,standalone Open,late unmounted IO and actual Upload row entry.

Inline review found and fixed two regressions with retained RED/GREEN evidence: single-file `originalFilePath` alias must advance to the new copy; cancel/reentry must clear a cached review request so an old handoff cannot reject legitimate Apply. No sub-agents were used under the user's delegation restriction.

Key product files: `quoteEditTarget.ts`, `quoteEditBridge.ts`, `EditInCadButton.tsx`, `partDocument.ts`, `workspaceSession.ts`, `useCadFiles.ts`, `MiniCad.tsx`, `quoteStore.ts`, `FileListGrid.tsx`, `FileUpload.tsx`, `PartLibrary.tsx`, plus `quoteApply.test.ts` / `quoteEditFlow.test.tsx`.

Index and APPROVALS hashes unchanged; all9frozen SPEC hashes match the registry. Native tracked worktree is clean/unmerged at `d694e51ff33e9fc8f19c6af00bd8b2ad194908ec`. No staging,commit,deletion,install,security/license changes or Save Quote/database action. No configured NotebookLM ID.

## Remaining acceptance

The completed live path is a generated **single-part**,strict ASCII LINE/CIRCLE/mm fixture. Live Library second Apply,multipart identity/settings cases,Back/cancel/retry/stale/native-IO fault paths and remaining original MVP input/selection/snap/history cases still need their own desktop evidence. Existing automated checks cover many of those boundaries but do not accept their full live contracts.

Ordinary AutoCAD DXFs with wider headers/resources/entities may still reject. ARC/straight-polyline admission,general multipart topology remapping and full Layers/Properties remain separate work. All46full approved contracts and overall M1/M2 release gate remain unaccepted. Native loaded DWG transaction/production Save stays **BLOCKED**.
