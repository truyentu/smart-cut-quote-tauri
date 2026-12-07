# Windows setup and desktop verification — 2026-11-14

Status: Desktop frontend, Rust check, full Windows bundles and app launch PASS; activation confirmed. Manual DXF import/integrated nesting and DWG runtime verification remain OPEN. See evidence and boundaries below.

## Checkout

- Repository: https://github.com/truyentu/smart-cut-quote-tauri, branch `main`.
- Local HEAD and live `origin/main`: `07fe2eb96d5da297acdf2912cfef468302fcafa7`.
- Checkout: `C:/Users/Kamira/Documents/Coding_project/smart+quote/smart-cut-quote-tauri`.
- All six requested setup/checkpoint documents read. No repository `AGENTS.md` found.
- No reset, clean, force push, cloud deployment, lockfile replacement, or dependency upgrade performed.

## Environment

- Portable Git: `C:/Users/Kamira/.agents/tools/git/cmd/git.exe`, version 2.56.1.windows.1.
- Existing global Node: 26.13.1. Task uses portable Node 24.22.3 LTS in sibling `.tools/`; official archive SHA256 verified.
- Rust stable 1.100.0, `x86_64-pc-windows-msvc`, minimal profile installed in sibling `.tools/`.
- Visual Studio Build Tools 2026 found with C++ tooling. Visual Studio 2022 C++ Build Tools installation also completed successfully (installer exit 0).
- Windows SDK 10.0.26100.0 and WebView2 157.0.4341.46 detected.
- Only 336 MB available RAM observed during installation. Build stages will run sequentially; `CARGO_BUILD_JOBS=1`, Node heap limit 4096 MB.
- Local environment helper: `../.tools/Enter-SmartCutEnvironment.ps1`, outside this Git repository. Dot-source it before commands where script execution is permitted. `../.tools/SmartCut-Npm.cmd` provides the same environment without depending on PowerShell script execution policy; it runs npm in the desktop workspace.

## Configuration

- User confirmed `LICENSE_SERVER_URL=https://smartcut-license.truyentungoc.workers.dev` and supplied its Ed25519 public key. Public key is stored only in the local helper, not reproduced here.
- Server `/health` returned `{"ok":true}`; public key decodes to 32 bytes. These checks do not verify activation or signed leases.
- Local test channel: `dev`, interval 604800 seconds, fail-closed true. No production signing certificate provided; standard unsigned test build requested.
- User confirmed ODA File Converter is not installed. DWG import verification remains blocked on ODA runtime.
- Supabase/web/database provisioning is outside this desktop setup task.

## Verification queue

1. Root `npm ci`: PASS, 1218 packages installed in 22 minutes. npm debug log confirms `verbose exit 0` / `info ok`. The initial PowerShell wrapper returned 1 because its `ErrorActionPreference=Stop` promoted npm's stderr warning to a terminating error; npm itself succeeded. Logs: `debug_output/windows-npm-ci.log` and sibling `.tools/npm-cache/_logs/`.
2. Workspace links: PASS, all three are junctions to this checkout's actual `packages/core`, `smart-cut-quote`, and `web`. npm audit reported 38 findings (8 low, 8 moderate, 20 high, 2 critical); no automatic audit fix or dependency upgrade run. npm 11.19.1 also warned about allowScripts review for 6 install-script packages.
3. Desktop `npm run build` (TypeScript, Vite, obfuscation): PASS on Node 24.22.3, exit 0. Log: `debug_output/windows-frontend-build-node24.log`. The initial sandbox attempt failed on parent-directory access in esbuild and blocked PowerShell helper loading; retry outside sandbox succeeded without source changes. Vite chunk/import warnings remain.
4. Desktop Rust `cargo check --locked`: PASS, exit 0, 9m 55s, one worker, with supplied license configuration. Log: `debug_output/windows-cargo-check.log`.
5. Full `npm run tauri -- build` including Windows bundles: PASS, exit 0, Rust release compilation 23m 13s. EXE (22,430,720 bytes), MSI (24,543,232 bytes), and NSIS setup (18,426,159 bytes) verified present. EXE Authenticode status is NotSigned, expected for this local dev-channel build. Log: `debug_output/windows-tauri-build.log`. Artifacts are under `smart-cut-quote/src-tauri/target/release/` and its `bundle/msi/` and `bundle/nsis/` subdirectories.
6. Desktop tests (`--maxWorkers=1`): 147/175 PASS, 28 fail in exactly the known files: duplicate detection (21) and edit cost (7). No additional failing tests relative to the recorded baseline. JSON: `debug_output/windows-desktop-tests.json`; command log: `debug_output/windows-desktop-tests.log`.
7. Rust `cargo test --locked --lib --tests -- --test-threads=1`: PASS, exit 0, 21 tests (10 nesting/multi-bin/timeout + 11 license config/scheduler/storage/signature tests), debug compilation 14m 28s. Compile-time license environment was cleared only in this test process because existing fixtures expect the bundled default test public key and offline-grace defaults. Log: `debug_output/windows-rust-tests.log`.
8. `npm run tauri -- dev`: launched in background at 17:26:56 +07:00 via `../Chay-SmartCut.cmd`, launcher PID 10844. Dev compilation completed in 2m 48s and ran `target/debug/smart-cut-quote.exe`. The actual SmartCut window is present (window ID 5114480, title `SmartCut - A product of T2N Group`). Fresh accessibility state verifies rendered Dashboard, `Trial: 7 days`, trial banner, `All Quotes (0)` and no tasks. Actual app is running with the supplied license URL/public key, dev channel and fail-closed true. Log: `debug_output/windows-tauri-dev.log`.

## UI verification boundary

Computer Use `@oai/sky` initialization initially timed out at 30 seconds and again at 60 seconds while npm and Visual Studio installation were active; both attempts reset the JavaScript kernel. After both installers finished (a relevant environment/resource change), initialization and `list_windows()` succeeded. Native SmartCut image capture then failed with `FrameArrived timed out: timed out waiting on channel`. A fresh inventory and accessibility-only snapshot succeeded and verified the rendered app. Clicking ACTIVATE by observed element index failed with `coordinate input geometry is unavailable`; fresh accessibility observation confirmed Dashboard stayed unchanged. No key was entered by automation. Native image capture remains UNVERIFIED; accessibility reads work. The user has been handed control for manual activation; do not capture or read the key-entry dialog during this handoff.

## Preliminary DXF / CLI smoke checks

- Actual desktop converter source `packages/core/src/lib/dxf-converter/index.ts` was bundled only into ignored `debug_output/windows-dxf-converter.cjs` for a Node smoke harness. Three DXF fixtures converted successfully: `pressure base.dxf` (1 item, demand 2), `khuon9.dxf` (1 item, demand 2), and `test_quote.DXF` (17 items, demand 34). Warnings about unsupported POINT/text/duplicate geometry remain; no claim of complete entity preservation. Report: `debug_output/windows-dxf-smoke.json`.
- Generated JSON for `pressure base.dxf` was passed to the existing `binaries/sparrow-cli.exe`, timeout 2 seconds, one worker, seed 42. Exit 0, status complete, 2/2 placements, utilization 0.3241021165. Result JSON counts and SVG XML root verified. Artifacts: `debug_output/windows-smoke-input.json`, `windows-smoke-result.json`, `windows-smoke-result.svg`.
- A separate legacy binary defect was found: `binaries/dxf-converter.exe` exits 1 with `Cannot find module 'C:\\snapshot\\refactor_dxf_converter_js\\dxf-converter-cli.js'`. Its SHA256 matches `refactor_dxf_converter_js/dxf-converter.exe`: `D27DB1E02F70606A74DB7145C1AD2B7892B2818073E4F3C09E799153F6C044AD`.
- Source inspection confirms current `smart-cut-quote/src/services/nestingService.ts` uses the TypeScript converter plus `run_nesting_integrated`; it does not invoke these legacy converter/CLI commands. The legacy binary is preserved, not rebuilt or replaced. Integrated desktop nesting and UI import still require runtime verification.

## Changes so far

- This checkpoint document.
- `docs/PROJECT_STATUS.md` links this checkpoint.
- Environment helper outside Git repository.
- `../Chay-SmartCut.cmd` outside Git is a convenience launcher for `npm run tauri -- dev` with the local Node/Rust/license environment.
- `npm ci` / workspace junctions naturally changed historically tracked `node_modules/` entries (217 observed after launch, including platform-specific shims, metadata and linked workspace snapshots). These are kept as installation effects; no Git cleanup/reset was performed. Product sources and root lockfile were not edited.
- Tauri CLI touched `smart-cut-quote/src-tauri/Cargo.toml` line endings. Git may show it modified, but `git diff` is empty and its normalized Git blob hash exactly matches `HEAD`; no manifest/dependency change was made. It is left alone while dev is running to avoid triggering a needless restart.
- No product source changes.
- Three existing diagnostic-only source paths still refer to the old E: checkout (`dxfParserService.ts`, `DxfRepairEditor.tsx`, `DxfRepairDialog.tsx`). These calls catch logging failures. They were inspected but not changed as part of the minimal build/run setup; no setup commands or new helpers use those paths.

## Manual license activation handoff

User confirmed they have a test license key and will enter it directly in SmartCut after launch. Do not request it in chat, read the license cache, or capture the dialog while the key is visible. Observe the status badge after the user finishes and the dialog closes.

Manual activation attempt returned `network error: activate status 409 Conflict`. Only redacted accessibility text was emitted during diagnosis; no license key is recorded in files or diagnostic output. In the repository's `license-server/src/handlers/activate.ts`, the 409 response is `max machines reached` when machine count is already at `max_machines`. This is a server-side activation-slot issue, not a desktop compiler or network-availability failure. Current admin routes support create/list/revoke only, without machine removal or quota update. User has been asked to supply a fresh test license with a free slot, update the quota themselves in D1, or continue with the legitimate Trial. No cloud changes/deployment or license bypass performed.

Root `package-lock.json`, desktop `package-lock.json`, and desktop `Cargo.lock` are unchanged according to Git diff after the full build.

## License activation resolved; UI smoke verification OPEN

- APPROVED: User explicitly chose to keep licensing and remove the old machine binding on the server.
- MANUAL: User logged into Cloudflare and ran a read-only D1 query. Their screenshot showed one matching machine, row `id=1`, activated on 2026-05-01. User then reported running the narrowly scoped machine-binding deletion and successfully activating the existing license in SmartCut. The agent did not execute the D1 mutation, deploy the Worker, revoke the license, or bypass licensing.
- OBSERVED: Fresh native SmartCut accessibility state shows `License active` and next verification `2026-11-21 18:08:17` in the displayed local time. Dashboard remains open, `All Quotes (0)`. No license key or fingerprint is included in this checkpoint.
- OPEN: Periodic online re-verification and restart/cache persistence have not been tested. Successful activation does not establish those behaviors.
- BLOCKER: Chrome UI access was stopped twice by Computer Use because it could not verify whether the current browser URL was allowed. Manual D1 work was required even after login.
- BLOCKER: Clicking the observed `NEW QUOTE` button returned `coordinate input geometry is unavailable`. A fresh read-only accessibility observation confirmed Dashboard remained unchanged. Prior native screenshot capture recovery is already exhausted; no repeat capture timeout sequence or alternative input helper was used.
- OPEN: User has been asked to import `dwg_test/output/pressure base.dxf` and run nesting manually. Existing converter/CLI smoke results above do not establish successful UI import or `run_nesting_integrated` execution in the desktop app.
- ODA remains absent; DWG runtime verification is still blocked. No product source or dependency changes were made to resolve activation.
