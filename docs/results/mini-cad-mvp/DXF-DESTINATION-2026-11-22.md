# Mini CAD selected DXF destination

Status: **implementation/build and bounded native Cancel/error checks PASS; successful selected export BLOCKED by the existing license guard**. No new full MVP case is promoted. Current matrix remains12PASS/18NOT_RUN and46fullcontractsNOT_RUN; native DWG/production Save gates unchanged.

[Plan](../../plan-mini-cad-dxf-destination.md) | [Master plan](../../plan-mini-cad-completion.md) | [Clean-machine checklist](CLEAN-MACHINE-CHECKLIST-2026-11-22.md). Evidence: `debug_output/cad-mvp/dxf-destination-20261122/`.

## Implemented behavior

Export DXF copy now uses the installed Tauri Save picker with a new-copy name suggestion. Cancel performs no native read/create, leaves the previous receipt/source/baseline/Map/history/dirty state intact and keeps a dirty-close dialog open. Geometry/layer snapshots are captured before awaiting the picker; context token, exact Map and entity/layer fingerprints refuse stale results, including A→B→A, edit/Undo, layer-only change and unmount.

The new destination-bound adapter invokes `create_cad_selected_copy`. The existing managed UUID command used by New Part and quote Apply is unchanged. Export continues to create a copy and leaves the source drawing dirty; production Save remains disabled.

Selected native publication validates request/content limits, absolute `.dxf` path, filename and regular canonical parent. Any existing target refuses, including identical bytes and aliases of the original source. A new target is staged with exclusive creation, write/sync/reread verification, published with a no-replace hard link, then reread again. Race losers cannot replace the winner. Stages remain beside the selected destination and error diagnostics identify their recovery path when staging began. No overwrite/rename/delete path was added. Existing active-license guard and security/capabilities remain intact.

## Verification

- Rust RED: the missing selected helper API was reproduced before implementation. Maintained real-disk tests now live in `cad_selected_tests.rs`; standalone actual helper suite **12PASS/0FAIL**, including the existing six managed-copy tests. Covers new Unicode/uppercase-DXF name, identical/different existing target, invalid path/parent/type/content, four concurrent attempts with one winner and source hard-link alias. Test directories/stages remain as evidence. PowerShell Tee logs are UTF16LE; the audit handles their BOM explicitly without rewriting them.
- Frontend RED:11 focused destination tests,6 failed before implementation (missing picker/Cancel/stale-before-I/O),5 existing rejection/managed branches passed. Focused GREEN11PASS. Affected file-flow/close/layer regression42PASS before one additional close-picker-Cancel regression; that overlap is not used as final source-consistent proof.
- Final **507/507 tests in42files**,315.75s,2workers/15s CLI timeout; TypeScript and plain Vite build exit0. All three checks have **372 identical current source pins**, including native source. No product source changes after these final checks. Existing Node localStorage/Vite mixed-import/chunk-size warnings retained. Whole-product627PASS/28knownFAIL is prior historical evidence and was not rerun in this slice.
- Full native `cargo check --locked --offline` **exit0**,17m23s; `cargo build --locked --offline --config profile.dev.debug=0` **exit0**,14m36s, existing Rust/Cargo1.100.0 and cached dependencies, no install/network. Build has29identical native/config pins. The new27,523,584-byte executable SHA is `f9f9c068784f2857e8677416eca2360fda623dc34d1ae774cfe6df77d2c94674`. Disabling debug symbols does not alter the license guard.
- Inline source review: `review.md`; no independent agent. Static pre-native audit PASS:551protected hashes unchanged, three intentional native-source changes separately recorded, prior15pins, fixtures/prior outputs/old executable/HEAD/index/nativeR42clean and exact historical status suffix preserved.
- Frontend additive local1420 deployment retained39assets/added2; JS`index-Exow6evZ.js` SHA`4da0fbf54c01555f50d5abbb8fc823bf29ff867ca9e830e885adf8732ae6a307`; CSS`index-BfGT3es_.css` SHA`3ddde97c87abc3c668eaf659e82b8f944c128f2ed94058032ce8bffee5e74943`. HTTP bytes matched the build. Old executable remains at its original path/hash.

## Native Cancel and real failure acceptance

The original agent-created app was observed as one clean Drawing1/0entities/Undo disabled/Redo retained, then closed normally for the required backend restart. The first500ms inventory still listed its windows; a fresh capture subsequently reported the window gone, and fresh inventory confirmed both app windows absent. This delayed close is retained honestly in the ledger; no prior coordinates/indices are reused.

Prepared fixture `four-types.dxf`:AC1021,mm,LINE/CIRCLE/ARC/closed LWPOLYLINE, two layers/currentCUT, ByLayer and explicit styles; SHA`7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e`. Its raw source audit uses an independent Python group-code reader without importing the product decoder. Disposable existing target and original fixture/EXE hashes are recorded in `native-inputs.json`.

Fresh executable launched through the official Computer Use API, main HWND525134, captures1073x932. The first NEW QUOTE navigation opened client selection and was canceled without creating a client/quote. Mini CAD then opened the actual four-type fixture through the native picker/inventory. ALL selected4; Move refused the whole group containing ARC without geometry/history changes, consistent with the approved Move profile. After Escape, selecting the LINE and moving by@5,10 committed exactly one transaction:10,20→50,20 became15,30→55,30; other three entities/layers retained.

The actual Save picker suggested`four-types-copy`. Escape returned to the same dirty source tab with4entities/1selected/Undo enabled/Redo disabled and unchanged LINE geometry. The first full path entered by automation used mixed slashes and Windows rejected it as an invalid filename; this was corrected to a normal backslash path before the native command was reached. This input error is retained in the ledger and is not a product failure.

Selecting new`outputs/selected-four-types.dxf` reached the existing active-license guard and returned exactly: `License bị khóa: network error: error sending request for url (http://127.0.0.1:8787/verify)`. No output or staging file was created. The tab stayed dirty with its path,4entities,LINE coordinates,layer state and Undo retained. Dirty-close Export-copy picker Cancel retained the close dialog; a second real new-path attempt returned the same license error and again retained that dialog/tab. Cancel returned to the drawing. One Undo restored the original clean LINE; Escape cleared selection.

Final state: one clean`four-types.dxf`,4entities/0selected,currentCUT/twolayers,506%,Select idle,inputempty,Undo disabled/Redo enabled. The license alert remains visible. No settings/credentials/license/security changes or quote/database writes. Source/error fixtures,existing target and old executable hashes unchanged;`outputs` still contains only the42-byte existing target. **56 ordered observations and42 screenshot regions, all uniquely retained.** `native-acceptance.json` and final`verification.json` explicitly distinguish these bounded checks from successful export. No`raw-output.json` was created because there is no successful output to audit.

- [x] Fresh source-consistent executable build/SHA and actual native launch.
- [x] Actual output-picker Escape; new selected path reaches command and returns real license failure without publishing.
- [x] Dirty-close picker Cancel and actual error retain dialog/tab; Cancel and Undo restore clean source.
- [ ] Successful selected publication/reopen/raw-output audit and existing identical/different target UI refusal: blocked before filesystem helper by license service availability. Existing12Rust real-disk tests remain evidence for helper behavior, not native UI success.
- [ ] Native deterministic filesystem fault/R+1 close interleavings remain unobserved.

No native filesystem write/readback fault injection or R+1 interleaving is claimed from mock tests. No independent AutoCAD/BricsCAD/AUDIT, power-loss durability, clean-machine install, native DWG preservation/loaded graph or production Save is certified. User has no additional CAD environment; local Rust availability is established and is not a blocker. Continue the remaining authorized local tasks after this checkpoint.
