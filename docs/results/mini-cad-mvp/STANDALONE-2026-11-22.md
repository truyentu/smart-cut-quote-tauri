# Mini CAD — standalone debug asset probe

Date: 2026-11-22. [Probe plan](../../plan-mini-cad-standalone-probe.md), [master plan](../../plan-mini-cad-completion.md), [previous eligibility checkpoint](ELIGIBILITY-2026-11-22.md).

**Result:** supported Tauri CLI standalone **debug** build and bounded native startup/Open/LINE/Undo/Redo smoke passed. The running WebView exposed `http://tauri.localhost/` and `/cad`, confirming the embedded frontend path. Production release, installers, clean-machine acceptance and native DWG/Save remain incomplete. The existing port1420 server was left running and unchanged; no server-off test is claimed.

## Build and retained failure

Installed Tauri CLI2.9.4 used existing Rust/Cargo, lockfile and cached dependencies, offline, with jobs1/incremental0 and isolated `debug_output/standalone-native-target`. No installation, signing configuration, credentials or license changes.

From `smart-cut-quote`, the successful command was:

```text
node node_modules/@tauri-apps/cli/tauri.js build --debug --no-bundle --ci --config ../debug_output/cad-mvp/standalone-20261122/relative-probe.config.json -- --locked --offline --config profile.dev.debug=0
```

The probe override changes only `beforeBuildCommand` to empty and `frontendDist` to `../../debug_output/cad-mvp/precision-input-20261121/frontend-dist`, relative to the original `src-tauri` config. It reuses the identical verified frontend; product configuration/source stays unchanged.

The first build exited0 after15m13s, but actual startup showed a `file:///C:/.../frontend-dist/` directory listing. In the installed `tauri-utils`2.8.0 source, the untagged `FrontendDist` enum tries URL before directory; `tauri-codegen`2.5.1 embeds assets only for the directory/files variants. The absolute Windows drive path supplied by the probe selected the URL path. This was a probe configuration defect. The first executable, config, logs and native observations are retained; build success alone was not accepted as runtime success.

Changing only that probe path to relative produced a second exit0 build after2m07s and the intended native UI. All application/native source pins remained identical across both attempts. Lowest monitored free disk was1,657,475,072bytes; guard never triggered. Final build free disk2,896,007,168bytes. No cleanup was performed.

| Artifact | Bytes | SHA256 |
| --- | ---: | --- |
| Final `debug_output/standalone-native-target/debug/smart-cut-quote.exe` | 47,533,056 | `a0086289831d1aa1f161a7ea30f288f3c620c84d07eff70dfe940b55ced91b6e` |
| Retained first `standalone-20261122/initial-file-url-smart-cut-quote.exe` | 27,544,576 | `76c4631265387555ec353d244eb9cc89eb60a6b62cd78f15503152693f663305` |

## Native observations

Both executables were launched through official Computer Use `sky.launch_app`, with unique main windows selected from official inventory. Console windows were never automated.

1. Final HWND5309624 loaded the dashboard at `http://tauri.localhost/`. It displayed the existing **License blocked** badge. No activation/authentication interaction was attempted.
2. Normal sidebar navigation opened MiniCAD at `http://tauri.localhost/cad`, with a clean empty drawing, canvas and supported tools.
3. Native Open selected the retained `dxf-destination-20261122/fixtures/four-types.dxf`. Inventory showed AC1021/mm, LINE1/CIRCLE1/ARC1/LWPOLYLINE1 and2layers. Confirmation opened four entities, currentCUT, clean.
4. Typed LINE endpoints20,40 and40,40 produced five entities/dirty. One Undo restored four/clean; Redo restored five/dirty; final Undo restored four/clean, Undo disabled/Redo enabled. This is a count/history and visible-line smoke; it does not certify every vertex, style or native DWG identity.
5. The clean probe was closed. A settled official inventory confirmed all standalone windows gone. Existing HWND4195862 and525134 retained four entities/zero selected/clean/currentCUT/Redo, at506% and635% respectively. Corrected4195862 was returned to foreground.

Source SHA remains `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e`. No export, selected-output publication or quote/Library/Apply transaction was attempted. Dashboard startup alone does not establish database persistence acceptance.

Evidence contains29observations,17observed actions including two explicit native closes,19image files/18distinct contents. An inactivity kernel reset explicitly reported the launch code unexecuted; official reinitialization/inventory preceded the real launch. One evidence-helper initialization error was corrected before app input. Both are retained. An initial audit checked complete process-window disappearance against the immediate close inventory, which still contained the transient console; the main window was already absent. A fresh settled inventory proves complete exit; both inventories and the failed assertion are retained.

## Verification and limits

`node debug_output/cad-mvp/standalone-20261122/audit.cjs --docs` verifies372source pins,29native pins,551protected pins,15older protected entries, HEAD/index, clean nativeR42, source/fixture/output/executable/asset/review hashes, prior checkpoint/ledger/image chain, exact historical status suffix, both build results, retained initial executable and actual native origin/inventory/history/final-session evidence. Matrix bytes are unchanged: **20PASS/10NOT_RUN; all46complete function contracts NOT_RUN**. No unrelated acceptance case is promoted.

No product code changed, so the earlier509MiniCAD/typecheck/plain-build results retain their identical-source scope; those suites were not rerun here. Historical whole-product654PASS/28known DB-initFAIL remains historical, not green.

Production prerequisite presence flags were allfalse, without recording values: release channel, license server/public key/check interval/fail-closed configuration and signing inputs. No production channel, bundler, MSI/NSIS, signature or install was exercised. ODA engine/resource availability and independent clean-machine deployment remain open. Current successful selected publication/actual database flows still require the existing license service. User confirms no independent CAD environment; the four missing external DWG corpus groups, preservation/private-context/regeneration admission, loaded native graph and native Save remain incomplete. Local Rust is available and is not a blocker.

Evidence directory: `debug_output/cad-mvp/standalone-20261122/`; key files `relative-build.json`, `relative-build.stderr.log`, `runtime.json`, `live-observations.json`, `actions.json`, `verification.json`, `frontend-dist-diagnosis.json`, `audit-recovery.json`. The master objective is incomplete.
