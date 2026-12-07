# MiniCAD native Scale refusal, layer deletion and style export - 2026-11-23

Decision: **PASS for all three requested acceptance branches on the licensed development profile.** Full-project and production gates remain open.

## Native acceptance

Target: `smart-cut-quote-save-v2.exe`, PID 12076, freshly selected window 132220; local development license active. Evidence root: `debug_output/cad-mvp/native-tail-20261123-045809/`. The observed input is **AC1021/mm, 6 entities** (LINE 1, CIRCLE 2, ARC 2, LWPOLYLINE 1), with layers `0` and `CUT`. This report uses the current inventory rather than the earlier 12-entity session summary.

| Case | Action and observed result | Result |
| --- | --- | --- |
| Scale 0 | Selected LINE `dxf:14`, base `0,0`, factor `0`; Preview displayed the unsupported/degenerate geometry diagnostic and Apply stayed disabled. | PASS |
| Scale negative | Same selection/base, factor `-2`; Preview refused and Apply stayed disabled. Positive-control factor `2` produced a valid preview and enabled Apply; changing back to `-2` removed the preview and disabled Apply. | PASS |
| Scale state preservation | Cancel returned Select, 6 entities, the same LINE coordinates (Start `10,20`, End `50,20`), clean tab, Undo and Redo both disabled. Final independent disk comparison also confirms every entity geometry remained unchanged. | PASS |
| Delete eligible empty layer | Created `QA_EMPTY_DELETE` (3 layers, current still CUT). Delete dialog Cancel retained the layer; Confirm removed only that empty layer (2 layers). Undo restored it (3), Redo removed it (2); 6 entities and selection remained unchanged. Reserved layer `0` refused the request with the expected guard diagnostic. | PASS |
| Export and reopen styles | Renamed CUT to `CUT_QA_STYLE` and changed its color to `#00ff00`, retaining Dashed/0.50 mm. Export reported verified output; reopening it in a second tab yielded 6 entities, 2 layers, current `CUT_QA_STYLE`, and clean history. Layer Manager showed the same style. A selected Circle read back raw color/linetype/lineweight `ByLayer` and effective color `#00ff00`. | PASS |

## Independent file verification

`verify-disk-readback.mjs` parsed the native output using the existing `dxf-parser` package and compared raw DXF layer and linetype records. All checks passed:

- Geometry, entity handles, raw explicit styles and ByLayer tokens are unchanged.
- Only the intended membership rename CUT -> CUT_QA_STYLE and layer color red -> green occurred.
- Current layer, layer flags, linetype definitions and 0.50 mm lineweight persisted.
- `QA_EMPTY_DELETE` is absent from the output; original fixture and disposable input hashes remain unchanged.
- Three pinned product source files remain unchanged.

Input SHA-256: `ACBE64A9A084EC303140461EFEA3425A0DE8A72E0BF1DEDDBBD89DAFBE3D633D`.
Output SHA-256: `2427502867331541F4EF8D2085AE4DAB1AF4181A9506BB9D4BB72F0AF41CD994`.

## Automated verification and evidence

Fresh focused run: **6 files / 120 tests PASS, exit 0** (transformGeometry, transformRuntime, layerDocument, layersRuntime, dxfLayerPersistence, dxfArcPersistence). The log retains React `act(...)` warnings and the Node localStorage warning; neither caused a failed assertion. No product fix was needed. The earlier 44 files / 528 tests, typecheck and build results are retained as prior evidence, not claimed as rerun here.

- `native-action-observations.json`: 49 timestamped accessibility observations; corresponding native screenshots were inspected during the run.
- `native-tail-result.json`: case ledger and target identity.
- `disk-readback.json`, `disk-readback.log`, `verify-disk-readback.mjs`: independent output comparison.
- `baseline-hashes.json`, `git-status-before.txt`, `focused-tests.log`: preservation and test evidence.
- `native-tail-input.dxf`, `native-tail-style-export.dxf`: disposable input and native output.

Computer Use recovered from stale element-cache/focus data by fresh target activation and screenshot focus verification. A WebView color popup hit-target refusal was resolved through a fresh observation and keyboard confirmation; no source or automation transport workaround was added.

## Final state and remaining scope

The QA input tab remains open with unsaved layer/style transactions in memory; its file on disk is unchanged. The exported-copy tab is active and clean, with 6 entities and one Circle selected. Existing project data and source fixtures were not overwritten, staged, committed or cleaned up.

These three requested gaps are closed. Held Shift, hover/live snap, pan/DPI, native deferred fault injection, other full native contracts, independent DWG/AUDIT and production signing/clean-machine admission remain separate and unpromoted.
