# Mini CAD — standalone asset build probe

Approved completion phase6, sequential artifact-only work. Production licensing/signing prerequisites are absent; retain production/release/clean-machine gates. No install, cleanup, credential/config restoration, agents, staging or commit.

- [x] Pin eligibility checkpoint, existing source/native/protected/fixture/executable/deployment inputs and exact status/matrix/master bytes. Record production prerequisite presence without values.
- [x] Use installed TauriCLI2.9.4 `build --debug --no-bundle`, existing locked/offline Rust toolchain and a new isolated target. A probe-only build override points at the already verified frontend assets and skips redundant beforeBuildCommand. No source/security/license/signing overrides. Retain >=1GB disk headroom; preserve incomplete artifacts if build fails.
- [x] Inspect actual build result and source/input/deployment hashes. First build exit0 but absolute Windows frontendDist selected URL/directory listing; retain executable/logs/UI. Relative probe path rebuild exit0; native origin tauri.localhost and normal MiniCAD navigation verified. Actual DXF inventory/Open plus LINE count/history smoke passed; probe closed clean. Both existing CAD sessions retained. No authentication/license bypass or installer operation.
- [x] Record what the probe proves and what remains absent: release-channel production pipeline, signing/MSI/NSIS, resource engines, successful selected publication/DB, independent clean-machine and DWG/Save acceptance. Audit and update checkpoint without promoting unrelated cases.

Result: [standalone debug probe report](results/mini-cad-mvp/STANDALONE-2026-11-22.md). Bounded local probe only; production/clean-machine/native DWG/Save gates remain open. Matrix20PASS/10NOT_RUN/all46fullcontractsNOT_RUN unchanged.
