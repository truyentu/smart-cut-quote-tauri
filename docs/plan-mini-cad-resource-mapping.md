# Mini CAD bundle resource mapping implementation plan

> Execute inline with executing-plans, systematic-debugging, TDD and verification-before-completion. No agents, staging, commits, install, cleanup or license/security/vendor/core changes. Packaging configuration is authorized by completion phase 6.

**Goal:** Install converter payloads at the paths already required by the unchanged Rust consumers.

**Architecture:** Change only `smart-cut-quote/src-tauri/tauri.conf.json` from an array to a source-to-target resource map. Map both EXEs explicitly to `binaries/<name>.exe`. Map the ODA directory to `resources/oda/`, preserving nested relative paths; do not use a flattening map glob. Installed CLI schema and cached tauri-utils 2.8.0 resource iterator/tests are the API reference. Do not edit protected consumers or supply a missing ODA engine.

**Tech stack:** Existing Tauri CLI 2.9.4, cached NSIS/WiX, Node/Python, prebuilt accepted debug EXE; no compilation required for this mapping-only probe.

## Design decision

The actual extracted old MSI and generated NSIS script both place converter files under `_up_/_up_/binaries`. The two Rust resolvers require `binaries/`. Alternatives: change protected Rust resolvers; relocate converter inputs; or explicitly map bundle destinations. The explicit map is the smallest change and preserves both consumers and vendor bytes. Directory mapping preserves future ODA subdirectories, whereas map globs flatten them. This is a packaging fix within the already approved sequential completion plan.

## Tasks

- [x] Snapshot config/status/matrices/master and prior verification/docs/packages/payload/scripts; confirm HEAD/index/R42/source/native/protected/tool/resource pins. Copy accepted EXE to new `debug_output/resource-map-native-target/debug/smart-cut-quote.exe` as an independent file, never a hardlink. Pin cached iterator/schema references.
- [x] Re-run the existing actual-payload regression against old MSI readback; expect exit 1 for the two missing runtime paths. Capture logs under `debug_output/cad-mvp/resource-mapping-20261122/`.
- [x] Change only resources to `{"../../binaries/dxf-converter.exe":"binaries/dxf-converter.exe","../../binaries/sparrow-cli.exe":"binaries/sparrow-cli.exe","resources/oda/":"resources/oda/"}`. Assert all other parsed config fields and protected inputs remain identical.
- [x] Package fresh unsigned debug NSIS and MSI using the prior relative frontend override and new isolated target. Retain marker-modified EXEs and restore only isolated target after proving a three-byte-only change. Stop exact bundler tree on tool download or disk below 1GB; require 2GB initial free. Preserve all previous packages.
- [x] Extract actual new MSI with cached dark.exe read-only, retain temp and warnings, verify exact four installed paths/bytes/hashes and run the same runtime-path assertion GREEN. Inspect NSIS script for exact destinations and absence of old `_up_` paths. Record unsigned metadata; no installation claim.
- [x] Review the minimal config diff and preservation audit; update report/status/master/gates/clean-machine handoff. Keep20PASS/10NOT_RUN/all46fullcontractsNOT_RUN and production/install/nativeDWG/Save gates open.

## Validation and files

- Evidence: `debug_output/cad-mvp/resource-mapping-20261122/`.
- Product diff: resource map only in `smart-cut-quote/src-tauri/tauri.conf.json`.
- Commands: existing `tauri.js bundle --debug --bundles <nsis|msi> --ci --no-sign --config <relative-probe.config.json>` with isolated CARGO_TARGET_DIR; `inspect_payload.py --require-runtime-paths`; final `node debug_output/cad-mvp/resource-mapping-20261122/audit.cjs --docs`.
- Report: `docs/results/mini-cad-mvp/RESOURCE-MAPPING-2026-11-22.md`. Prior build proves application code only; these new packages use a prebuilt debug EXE and do not prove a fresh production build with the new config.
- Recovery: preserve `.before` config as evidence; make any correction through a minimal patch without resetting the dirty workspace or replacing older artifacts.

Outcome: exact MSI converter runtime paths GREEN; NSIS generated destinations correct. Unsigned prebuilt-debug packaging only; production/install/native gates remain open.
