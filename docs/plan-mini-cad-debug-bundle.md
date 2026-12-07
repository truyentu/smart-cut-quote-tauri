# Mini CAD debug bundle implementation plan

> Execute sequentially with executing-plans. No agents, staging, commits, installation, cleanup or production/license changes.

**Goal:** Produce and inspect a development installer from the already tested embedded-frontend EXE, while retaining production and independent-machine gates.

**Architecture:** Use installed TauriCLI2.9.4 `bundle` and the existing standalone target/config. This packages existing bytes without changing product source or rebuilding frontend. Preserve the previous standalone evidence and all original CAD sessions/files. Unsigned debug artifacts are labeled as development only; production signing remains required.

**Tech stack:** Existing Node/Tauri CLI, cached NSIS/WiX, PowerShell signature metadata and read-only package inspection tools if present.

## Steps

- [x] Pin the standalone verification, report/plan/ledger/images, current source/native/protected inputs, exact status/matrix/master bytes, final EXE, configured resources and cached bundler tools. Record signing-variable presence using the names actually read by `sign-windows-artifacts.ps1`; never record their values.
- [x] Run installed `tauri.js bundle --debug --bundles nsis --ci --no-sign --config <existing relative-probe.config.json>` with the existing isolated CARGO_TARGET_DIR and local toolchain. Capture command/stdout/stderr/exit/output hashes. Monitor >=1GB disk headroom and stop the exact bundler process tree if the guard trips or the bundler requests a missing-tool download. Do not change production configuration or resource list to make it pass.
- [x] Inspect the actual generated NSIS script/resource paths and package metadata. If successful and headroom permits, also run the supported MSI bundle against cached WiX. Preserve every failed attempt and intermediate artifact; do not launch either installer. Verify packaged EXE/resource hashes through a read-only available extractor or identify precisely where generated-script evidence is weaker than payload readback.
- [x] Audit source/EXE/resource/tool/prior-evidence preservation, capture signature status without signing, and update checkpoint/master/clean-machine handoff. Keep20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unless separate case criteria are actually proved. Production signing/channel/license, install/restart, database publication and native DWG/Save remain incomplete.

## Files and validation

- Artifacts/logs/helpers: `debug_output/cad-mvp/debug-bundle-20261122/`; bundle output remains under `debug_output/standalone-native-target/debug/bundle/`.
- Report: `docs/results/mini-cad-mvp/DEBUG-BUNDLE-2026-11-22.md`; prepend `docs/PROJECT_STATUS.md`, append master/gate/checklist checkpoint without changing historical evidence.
- Main validation command: `node debug_output/cad-mvp/debug-bundle-20261122/audit.cjs --docs` after the actual result is recorded. Source unchanged means earlier509MiniCAD/typecheck/plain-build evidence retains its identical-source scope; do not repeat unrelated suites.
- This plan is a local packaging probe within completion phase6. It does not replace the required production package or authorize an install, upgrade or uninstall.

Outcome: packaging/inspection probe complete; runtime resource contract FAIL. Preserve RED evidence and fix resource mapping in the next isolated slice. Production/install gates remain open.
