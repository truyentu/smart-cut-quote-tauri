# Isolated native HMR and revised DXF writer acceptance

Decision: **Supported native GUI HMR slice and revised DXF Export/reopen PASS; master incomplete.** Supersedes the disk/build/GUI-tool/Export-blocked statements in earlier checkpoints for these cases only. Historical ledgers and their aggregate totals remain unchanged.

## Environment and build

The user manually deleted the two approved source Cargo cache directories. Fresh checks found both `smart-cut-quote/src-tauri/target/debug/build` and `incremental` absent. Free C: space was 6,996,279,296 bytes before the isolated build; final inspection found 6,625,898,496 bytes. The agent did not delete additional files.

`Build-IsolatedQA.ps1` completed exit0 in about70seconds, reusing `debug_output/dxf-destination-native-target`, with one build job. Cargo used `--locked --offline`; the log nevertheless contains rustup channel synchronization/rust-src downloading, so this was not a fully network-isolated toolchain operation. Output: `smart-cut-quote-isolated-qa.exe`,27,786,752 bytes, SHA256 `C4D5090CAF3FE7C43393620E02CABEB2A073C84DE87FF736085EC472DECA4F5F`.

Eight source/config pins and the old Save v2 EXE remained unchanged. The overlay only selects a distinct QA window title and devUrl `http://127.0.0.1:1425/hmr-ui.html`. Existing development license profile was reused without issuing/resetting credentials or changing guards. This is a development build, not a signed production package.

The source-copy server initially failed dependency discovery, then loaded incompatible React18 runtime/React19 renderer and showed a blank window. Read-only native DevTools Console identified `ReactCurrentDispatcher`. The QA-only server was corrected with a node_modules junction, React/ReactDOM aliases to app React19.2.0, React/DOM/Zustand dedupe and a separate cache. The empty QA window was reloaded before acceptance state was created; no reload was performed on the old window or after dirty acceptance state was established. The server log records later HMR updates, with no page reload.

## Native GUI acceptance

Official Computer Use controlled window5178038, title `MiniCAD isolated native QA`, process13832. Before HMR, created Drawing1 LINE10,20→50,20 and Drawing2 CIRCLE90,60/R8, each dirty with its own history. Opened the disposable resource fixture as a third tab, selected LINE14 and applied endpoint50→57 through Advanced Geometry Preview/Apply. Color/linetype/lineweight remained ByBlock.

Appended one comment at a time to sandbox copies of `dxfDocument.ts`, `dxfStyles.ts`, `workspaceSession.ts`, `layerDocument.ts`, and `session.ts`. For every update, observed all three dirty tab labels, active7-entity source, selection, CUT_NATIVE_FINAL current layer and ByBlock fields. Native Undo returned LINE end50,20 and the source clean marker; Redo restored57,20 and dirty state. No detached-workspace error occurred. After all five updates, switched to each inactive scratch tab: Undo produced0 entities and Redo restored1, without changing the other tab's dirty marker. Inactive tab switching/history was checked after the combined five updates, not separately after every update. Transient panel UI such as Advanced mode can reset during Fast Refresh; no preservation claim is made for that UI state.

Native Export created the previously absent `native-resource-copy.dxf` in the evidence directory and displayed **Đã xuất và kiểm tra** with that exact path. **Mở lại bản copy** returned AC1021/mm inventory,7entities/2layers, then opened a clean fourth tab. Selected LINE14 in the reopened file: end57,20, layer0, all three ByBlock values retained. Original source tab and both scratch tabs remained dirty; reopened tab had Undo/Redo disabled.

## Independent verification

`node debug_output/cad-mvp/isolated-native-20261123/verify-native.mjs`: **17 groups PASS, exit0**. Twelve groups compare disk bytes/raw pairs/parser/build/source pins/HMR triggers/log, and five groups audit timestamped native AX records. The latter corroborate recorded GUI observations rather than running new GUI actions. Initial verifier attempts needed UTF16LE log decoding and comma-token-aware AX geometry parsing; final checks pass without changing product behavior or acceptance values.

- All raw code pairs equal source except LINE14 group11 changing50→57.
- LTYPE CONTINUOUS23/DASHED24, LAYER0=25/CUT_NATIVE_FINAL26, HANDSEED27 preserved exactly.
- Raw ByBlock62=0,6=BYBLOCK,370=-2 retained; no truecolor added.
- Independent dxf-parser reads AC1021/mm/7entities and endpoint57,20; identities unique and below HANDSEED.
- Output matches the previously independently checked current-source writer output; source fixture remains identical to the pinned ByBlock input.
- Five real product modules and eight build pins unchanged; only sandbox comments changed for HMR.

Output SHA256 and source SHA256 are recorded in `native-readback.json`.

## Evidence and handoff

Evidence root: `debug_output/cad-mvp/isolated-native-20261123/`.

- `build.json`, `build.log`, `frontend-pins.json`, `hmr-triggers.json`.
- `frontend-server-final.log`; earlier server failure logs retained.
- `native-observations.json`: complete timestamped AX observations, including final reopened selection. Screenshots were inspected in the official tool transcript; no saved PNG artifact is claimed.
- `native-resource-copy.dxf`, `verify-native.mjs`, `native-readback.json`.

Old Save v2 process12076/window132220 stays open. Port1420 remains disconnected; only127.0.0.1:1425 listens. QA process13832 and its server (exec session77809/process15228) remain running to preserve three dirty test tabs/history. Do not reload/stop either instance without preserving relevant state. The running QA app owns a staging artifact in the evidence directory; no cleanup was attempted. No product source/security/license change, commit, staging, force process termination or agent delegation.

Remaining: exact old pre-fix tab/history recovery is still uncertified; restarted125% DPI interaction and center/post-pan hover combinations remain unaccepted. Official input API does not expose held-Shift click, pointer-only move or middle-button drag; prior supervised evidence stays bounded. Native cfg(test)/subprocess async results remain valid for their stated seam and do not certify physical disk-full/power-loss or all GUI timing. Loaded native DWG graph/Save admission, independent DWG/AUDIT evaluator, four missing provenanced corpus groups, production service/signing and clean Windows target remain external dependencies.
