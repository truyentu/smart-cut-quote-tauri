# Selection/Delete and canvas focus — 2026-11-22

The corrected native app passes the bounded selection/Delete sequence. A real focus defect was reproduced, covered by a failing regression, and fixed in the selection branch of the actual canvas. The overall completion plan remains open.

Plan: [selection/Delete](../../plan-mini-cad-selection-delete-acceptance.md). Root cause: [canvas focus](../../spec-mini-cad-canvas-selection-focus.md). Evidence: `debug_output/cad-mvp/selection-delete-20261122/`.

## Defect and correction

The original native run selected LINE+CIRCLE, protected geometry while editing command text, then clicked the selected LINE. Keyboard Delete left all four objects intact because the canvas prevented default mouse focus and retained command-input focus. Observation 20 and `native-failure.json` retain the failure. An earlier history test used a focusable canvas mock, hiding this integration gap.

`MiniCadCanvas.tsx` now exposes a focusable host and calls `focus({preventScroll:true})` only when handling selection. Existing modal, invalid-pointer, pan, Modify and point-input branches return before that call. The maintained `selectionSnap.test.tsx` uses real stage handlers and sends Delete to the actual focused element. It verifies input protection, focus transfer, one batch, exact IDs/object references after Undo/Redo, and point-prompt focus. These are the only two changed product files relative to the retained 372-file slice baseline.

## Verification

| Check | Result |
| --- | --- |
| RED, original canvas with new focused-target regression | 1 expected FAIL, 2 PASS, 17 skipped |
| Focused selection/snap suite | 20/20 PASS |
| Full Mini CAD suite | 509/509 PASS, 42 files, one worker, 248.71 s |
| TypeScript `--noEmit` | Exit 0 |
| Plain Vite build | Exit 0 |
| Native corrected sequence | Observed below |
| Retained-source and evidence audit | `verification.json`, exit 0 |

GREEN/full/typecheck/build each record identical source pins before/after. Existing localStorage and Vite import/chunk warnings are retained. Whole-product tests were not repeated for this two-file correction; earlier 654 PASS/28 known DB-init FAIL remains historical. The unchanged native EXE/backend retains its earlier Cargo/disk-helper evidence.

## Corrected native sequence

Corrected window HWND4195862 opened the retained four-type/two-layer DXF through the real picker and explicit inventory confirmation. At 506% zoom, the rectangle from screen `(67,531)` to `(520,708)` corresponds approximately to WCS x5..95, y15..50. It fully contains LINE10,20→50,20 and intersects CIRCLE95,35/R12; ARC and closed polyline lie outside.

- Observation 31: left-to-right window selects LINE only. Observation 33: right-to-left crossing over the same bounds selects LINE+CIRCLE; four objects remain clean.
- Observation 39: actual input `abc`, Home, Delete becomes `bc`; four objects/two selected and history remain intact.
- Observations 42–46: click selected LINE transfers keyboard ownership; Delete removes the intended batch, leaving ARC+polyline/two objects/dirty. One Undo restores four clean objects/two selected; Redo removes the batch again; Undo returns clean.
- Observations 47–48: toolbar Delete also removes two objects as one batch; one Undo restores four clean objects.
- Observations 50–57: during LINE, a canvas click snaps to 10,20. Typing `@5,-2` directly without refocusing previews 15,18; Enter commits a fifth object. Properties show Start10,20 / End15,18 and ByLayer CUT style. Escape ends the tool; one Undo restores four clean objects.
- Observations 60/62 inspect restored source LINE10,20→50,20 on layer0 with explicit mint color, and CIRCLE95,35/R12 on CUT with ByLayer fields. No native UUID exposure is claimed.

The first inspection click added the new LINE to the prior two-object selection as designed; Escape then isolated it for Properties. Accessibility reported the root document as focused even while the input visibly had a caret; actual text entry and the resulting geometry establish input delivery. Observation64 contained an occluded image; explicit foreground activation and observation65 confirmed the original session without replaying a geometry action.

## Deployment and retained state

Verified assets were added to the existing local test server, retaining 41 older assets. Current JS `/assets/index-D7yFAafU.js`, SHA256 `6a2d1c64f83183cf8a61b5fac884aa115408860196c32d6b50e8b24f1b76d2eb`. The existing native EXE remains SHA256 `f9f9c068784f2857e8677416eca2360fda623dc34d1ae774cfe6df77d2c94674`.

The plain production frontend hides the DEV-only Dashboard Mini CAD entry. A retained test-server HTML redirect loaded the existing `/cad` route in a second native instance. Before acceptance, the exact built index was restored and its HTTP SHA256 verified: `770f605f89edfd3a70f70100ad23b737b60f1b99fdf9dbdbdeb8c2d6b18c8395`. No product bundle, route authorization, license guard or backend was altered by that navigation helper.

Original window HWND525134 remains four-types.dxf / four objects / zero selected / clean / CUT / two layers / 635% / Select idle / empty input / Undo disabled / Redo enabled. The initial disposable tab was closed clean before the correction. The second corrected instance is retained at the same source, four clean objects, 506%, Undo disabled/Redo enabled for subsequent acceptance.

66 ordered observations, 56 exact actions, 54 unique image paths/52 contents. Audit checks 372 current source pins with only the two intended differences, 29 unchanged native pins, 551 protected and 15 older protected files, HEAD/index, clean native R42, original inputs/outputs, old/current EXEs, retained assets, prior review archive/manifest/files, previous verification/images/documents and exact historical status suffix. The source DXF remains SHA256 `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e`. No export/database publication or selected output/stage occurred.

The earlier development review ZIP is preserved as a historical snapshot; it predates this correction. No standalone release/package/install acceptance is claimed.

## Remaining acceptance

Original matrix remains **15 PASS / 15 NOT_RUN**; all 46 complete contracts remain NOT_RUN. SELECT-02 still lacks observed held-drag blue/green overlays; DELETE-01 still lacks exact native identity inspection. The actual-canvas regression proves exact ID/reference restoration in the model, and the native UI establishes bounded behavior. Neither substitutes for unobserved complete contract criteria.

Continue native branches not yet observed, lifecycle/revision/fault cases and release preparation. Successful selected persistence/actual DB remains blocked by the existing license-service network error. Independent native DWG preservation/corpus/private-context/regeneration/loaded graph/Save and clean-machine gates remain open. User has no external CAD; local Rust exists. No agents, staging, commits, installation, cleanup or security/license changes.
