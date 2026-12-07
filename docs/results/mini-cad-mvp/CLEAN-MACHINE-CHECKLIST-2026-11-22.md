# Mini CAD clean-machine release checklist

Status: preparation only. The available Windows development machine is not an independent clean-machine or native-CAD evaluator. The user has no additional CAD environment. No installer has been certified by this checklist.

Authority: [master completion plan](../../plan-mini-cad-completion.md), [native gates](COMPLETION-NATIVE-GATES-2026-11-22.md), [selected DXF destination plan](../../plan-mini-cad-dxf-destination.md).

## Available build prerequisites

- Existing local Rust/Cargo 1.100.0 under sibling `../.tools`; offline application `cargo check --locked --offline` passed for the selected-destination backend. Actual command/log: `debug_output/cad-mvp/dxf-destination-20261122/cargo-check.*`.
- Frontend Mini CAD 507 tests, TypeScript and plain Vite production build passed on the same 372 source pins; frontend is served locally on port1420 with old assets retained.
- NSIS `makensis.exe` and WiX `candle.exe`/`light.exe` are present under `C:/Users/Kamira/AppData/Local/tauri/NSIS` and `WixTools314`. Their presence is not a successful package or install test.
- Native debug build passed (`cargo-build.*`),EXE SHA256 `f9f9c068784f2857e8677416eca2360fda623dc34d1ae774cfe6df77d2c94674`. Earlier executable retained. Actual selected pickerCancel and existing-license networkerror/dirty-close retention observed. A localhost1420 debug app is not a standalone installer.
- Current product regression:654PASS/28known DB-initFAIL serial; two-worker653PASS/29FAIL includes one quote-wait failure,isolated8PASS.15extra evidence-only probesPASS. Fullproduct is not green.
- Installed TauriCLI2.9.4 help/cachedtauri2.9.3 build logic inspected; production asset embedding must be verified through the supported CLI build. Do not invent custom-protocol/Cargo/security changes. Source dxf-converter/sparrow exist; ODAresource isREADMEonly/noengine. Review snapshot omits vendor runtimes.
- Diskfree about2.10–2.66GB during preparation,last2,642,702,336bytes; isolatedtarget3.96GB/oldertarget11.34GB retained. A fresh standalone build/package was not attempted in this headroom. No cleanup/install performed.

## Artifact preparation

- [x] Bounded local command acceptance and source/input/output SHA audit: [final-local report](FINAL-LOCAL-2026-11-22.md),372source/29native pins,original inputs/outputs preserved. Successful selected publication/reopen and native fault/revision branches remain blocked/unobserved.
- [x] Pin development review frontend/nativeEXE/source/build inputs/architecture/mode/manifest/ZIP. `debug_output/cad-mvp/final-local-20261122/review-artifact/`:18files; ZIP11,744,811bytes SHA256 `d146f59ed6222ca4ea5ce4f95337cdd17bd4e682f94714f09646a20694dccb2b`. ManifestSHA `b7a78c2bcf6e8cfc111b85e587dc8eca0a4cf04cc5ccdf6348f362bbfe663b61`. CRC/all entrySHA readback verified. Development review only; copied host/package not launched/installed.
- [ ] Pin a future standalone production package/version/channel and exact bundled resources. The development snapshot does not satisfy this requirement.
- [ ] Run the installed Tauri bundler with cached dependencies; retain its exact command and logs. Do not change security/license/signing configuration to make packaging pass.
- [ ] Verify the package contains the intended bundled frontend and starts without the development server. Distinguish a development review package from a production release.
- [ ] Record license-server/public-key/channel prerequisites through the existing documented configuration; do not place credentials or activation state in the artifact/report.

Current selected-output command reaches unchanged license guard and returns networkerror at`http://127.0.0.1:8787/verify`; no new output/stage. Retain this gate. Review README includes loopback-only host instructions and current build provenance,without activation state. Host syntax checked but not launched; inspect existing1420owner before any later review launch. Preserve the existing source executable,targets,evidence and archive.

## Independent Windows install/restart acceptance

- [ ] Record Windows build/architecture, WebView2 presence/version, installer SHA and application version. Install and launch through the intended user workflow.
- [ ] Confirm normal startup and existing license behavior without developer tools or localhost1420.
- [ ] Open a retained qualified fixture, inspect inventory/units/layers, edit, Undo/Redo, export to a new selected DXF, exit/restart and reopen actual output.
- [ ] Verify source and preexisting destination hashes before/after Cancel, refusal and successful new-file publication. Confirm errors leave the dirty drawing open and show a usable diagnostic/recovery stage when applicable.
- [ ] Verify New Part/Library/Edit→Apply with non-default quantity/material/machine/operations and no duplicate rows. Retain actual store/database/readback evidence; mock tests alone do not establish installation acceptance.
- [ ] Verify compact layout, shortcuts, pointer/typed precision and modal/dirty-close behavior on the clean machine.
- [ ] Record package upgrade/uninstall behavior only when explicitly authorized on the test machine, preserving user drawings and retained source copies.

## Separate native DWG admission

- [ ] Supply missing corpus groups with provenance/SHA and independent AutoCAD/BricsCAD/ODA-compatible evaluator.
- [ ] Complete original/open-save-reopen/AUDIT and private context/regeneration/dependency comparisons required by native R42.
- [ ] Admit full native document transactions/history and production Save only after those gates pass. DXF-copy acceptance does not satisfy them.

Until the named evidence exists, clean-machine installation, independent DWG/AUDIT and production Save remain unverified. Continue other authorized local Mini CAD tasks in the meantime.

## Local standalone debug probe checkpoint

[2026-11-22 report](STANDALONE-2026-11-22.md): actual supported CLI debug/no-bundle build exit0, final EXE SHAa0086289831d1aa1f161a7ea30f288f3c620c84d07eff70dfe940b55ced91b6e. Native origin tauri.localhost root and/cad, qualifiedDXF Open and LINE count/history smoke verified. First absolute Windows frontendDist probe selected URL; failure retained, relative probe-only path fixed. Existing1420server left running and unchanged. This is local embedded-startup evidence, not server-off, production, bundler/signature, independent clean-machine or database persistence acceptance. All production presence flags absent and startup License blocked. Checklist production/install boxes remain unchecked; current tests retain prior509MiniCAD/source-identical scope.


## Debug bundle inspection checkpoint - 2026-11-22

[Report](DEBUG-BUNDLE-2026-11-22.md). Cached-tool debug NSIS/MSI exit0; both unsigned, neither installed. MSI actual payload hashes match, converter runtime paths FAIL (_up_/_up_/binaries versus binaries); intentional RED retained. NSIS script confirms defect, compressed payload unextracted. Marker-only app changes retained and original EXE restored exactly. No product change or gate promotion. Next: packaging resource-map fix and isolated payload verification.20PASS/10NOT_RUN/all46fullcontractsNOT_RUN; nativeDWG/Save/license/DB/production/install gates remain open.


## Resource mapping fix checkpoint - 2026-11-22

[Report](RESOURCE-MAPPING-2026-11-22.md). Explicit config resource map fixes converter installed paths. Fresh isolated unsigned debug NSIS/MSI exit0; actual MSI unchanged assertion RED1->GREEN0, exactfour payload paths/hashes match. NSIS script correct; payload unextracted. Earlier failed packages/EXEs/source/core/security/license preserved. This resolves the local packaging-path defect only; no fresh Rust/production build, install/runtime or external gate acceptance.20PASS/10NOT_RUN/all46fullcontractsNOT_RUN; remaining manual/license/DB/production/nativeDWG/Save gates open.


## Curve creation checkpoint - 2026-11-22

[Report](CURVE-CREATION-2026-11-22.md). Actual scratch ARC CW270/CIRCLE2P relative-polar/CIRCLE3P analytic Preview/commit/Properties; invalid/Back/Cancel/activeUndo and threeUndoRedo preserve full localUUIDs/geometry. Scratch closedclean,source sessions retained.80observations/69actions/32images31contents; no product/config/build change. CCW/reorder/numericalbroaderpermutations remain open;20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged. Remainingmanual/license/DB/production/install/nativeDWG/Save gates incomplete.


## Curve direction and limits checkpoint - 2026-11-22

[Report](CURVE-DIRECTION-LIMITS-2026-11-22.md). Native scratch ARC CCW270 / reorderedCircle3P / Circle2P radius-coordinate refusals, Back and R1000000 geometry accepted; threeUndoRedo preserves localUUIDs/styles/geometry; clean scratch closed/source restored.60observations/59inputs/29images26contents; source/config/build unchanged. Zoom to fit for validR1000000 stops at10% with no visible curve: observed issue remains open, next focused RED/GREEN viewport task.20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged; lower-threshold/broaderpermutations/manual/license/DB/production/install/nativeDWG/Save gates incomplete.


## Large-geometry Fit checkpoint - 2026-11-22

[Report](LARGE-GEOMETRY-FIT-2026-11-22.md). Supersedes the earlier pendingFit note:localMiniCAD camera/wheel/fractionalpercentage correction;RED4fail->focused18PASS/full515PASS/typecheck/build0. Newnative329284:C2P R1000000wholecircleFit0.0191%,wheel0.021%/0.0189%,stablelocalUUID/geometry/stylesUndoRedo,clean scratchclosed;four-typeDXF normalFit506%/4clean.33observations/31attempts/29returned/2cachedindexerrors/39images. Current373pins+beforeexceptions/oldassets/evidence/source/native/protected checked;2assetsadded/43retained,temporaryroute restored. Matrix20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged. Remainingmanual/DPI/heldinput/hover/fault/broadnumeric/license/DB/production/install/nativeDWG/Save gates incomplete. Masteractive.


## Compact viewport checkpoint - 2026-11-22

[Report](VIEWPORT-COMPACT-2026-11-22.md). Bounded747×932 native Fit/wheel/picking/Properties scroll-toggle/LINE preview-cancel accepted; same seeded LINE color Redo/Undo preserves geometry and clean source.39observations/36attempts/34returned/2errors/49images40contents. Exact1073×932 restore failed (incidental357px), recovered maximized1080×1880; pan/DPI/very-narrow layout remain unaccepted. Source373/native29/protected551/served46/prior188 pins preserved; no product/build/deployment change. Prior515tests/typecheck/build source-identical historical scope.20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged; master incomplete. Next:Selection/Snap/Cancel/observable failure branches; external/nativeDWG/Save/license/DB/production/install gates stay open.


## Selection/Snap/Cancel checkpoint - 2026-11-22

[Report](SELECTION-SNAP-CANCEL-2026-11-22.md). Bounded native window/crossing1vs2, empty/idleEscape, Endpoint unmatched refusal/exact10,20, settings draftEscape, BOGUS generic refusal,1000001 coordinate refusal/recovery, activeUndo, LINE-to-Circle switch and layered Move previewEscape accepted. Seeded colorRedo/Undo preserves LINE10,20->50,20/styles; final4clean/0selected/CUT/504%/Select/emptycommand/Advancedclosed/Redo.39observations/36returnedinputs/0errors/79images41contents. Source373/native29/protected551/served46/prior265 pins preserved; no product/config/build/deployment change. Historical515tests/typecheck/build source-identical, not rerun. Shift/hover/liveoverlay/mid-dragCancel/exactIDs/radius boundaries remain unaccepted;20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged, master incomplete. Next:async file/session staleOpen and observable failure/revision branches. NativeDWG/Save/license/DB/production/install/external gates remain open; user no externalCAD,localRust exists.


## File/session async checkpoint - 2026-11-22

[Report](FILE-SESSION-ASYNC-2026-11-22.md) | [Plan](../../plan-mini-cad-file-session-async.md).47PASS/4files (21new acceptance/26maintained); native hash-conflict refusal, malformed framing refusal, valid retryEscape and seeded colorRedoUndo retain4clean/0selected/CUT/Select/504%/emptycommand/Redo.25observations/20returnedinputs/0errors/62images/35contents.373source/370prior/46served pins preserved; native29/protected551/R42/HEAD/index retained. No product/config/build/deployment change. Controlled native race and export fault/newer-revision close remain NOT_RUN;20PASS/10NOT_RUN/all46fullcontractsNOT_RUN, master incomplete. Next:remaining observable Curves/Transforms/Layers native branches; existing held-input/hover/viewport and external gates stay open.


## Native Curves/Transforms/Layers branches checkpoint - 2026-11-22

[Report](NATIVE-BRANCHES-2026-11-22.md) | [Plan](../../plan-mini-cad-native-branches.md). Bounded native Circle2P lower-bound refusal/recovery with exact R0.000001/UUID history, Rotate0/360 no-op/-90 non-origin, Scale-1 refusal, arbitrary/reversed keep-source Mirror, four-field Match/history/source-in-destination refusal and isolate/replace/restore/eligible-only ALL accepted.126observations/105attempts/104returned/1popup-targeterror/221images117contents. Original seeded colorRedoUndo and4clean/0selected/CUT/504%/Select/emptycommand/Advancedclosed/Redo retained.373source/468prior/46served pins plus native29/protected551/R42/HEAD/index preserved. No product/test/config/build/deployment change; prior tests/build historical. Selection pruning/OffFreezeLock combinations/keyboard-focus Undo remain unaccepted;20PASS/10NOT_RUN/all46fullcontractsNOT_RUN/master incomplete. Next:bounded layer eligibility/pruning/flag combinations; held-input/hover/viewport/nativeasync and externalDWG/Save/license/DB/production/install gates stay open.


## Native layer eligibility checkpoint - 2026-11-22

[Report](LAYER-ELIGIBILITY-2026-11-22.md) | [Plan](../../plan-mini-cad-layer-eligibility.md). Bounded native Off/Freeze selection pruning, independent Off+Freeze/thaw/On flags, eligible-only ALL, current-layer guards, locked LINE inspection and mixed Properties/Move atomic refusal accepted.78 observations/67 attempts/63 returned/4 input errors/147 images. Copy restored clean and closed; original seeded color Redo/Undo and4clean/0selected/CUT/504%/Select/emptycommand/Advancedclosed/Redo retained.373source/715prior/46served pins plus native29/protected551/R42/HEAD/index preserved. No product/test/config/build/deployment change; tests/build historical.20 PASS / 10 NOT_RUN; all46 full contracts NOT_RUN; master incomplete. Next:keyboard-focus Undo/Redo and remaining local selection/snap/cancel branches. Held-input/hover/pan/DPI/controlled native async-export faults and nativeDWG/Save/license/DB/production/install gates remain open.
