# Mini CAD selected DXF copy destination

> Execute inline using executing-plans/TDD. This is the already authorized destination/failure slice of the master completion plan. No agents, staging, commits, dependency installs or cleanup. Keep the existing managed-copy API for quote integration. Do not enable or rename native DWG Save.

**Goal:** Let the user choose a new `.dxf` destination, cancel without side effects, and refuse every existing target while retaining the opened source and exact document ownership.

**Architecture:** Use the installed Tauri dialog `save` API for the existing Export-copy action. Capture the active document/Map/layers/context before opening the picker; recheck them after its result and at each existing persistence boundary. Adapt `DxfIO.create` to a new license-guarded native create-only destination command; leave managed UUID copies used by quote bridges unchanged. Backend stages in the selected parent, syncs, rereads and publishes with a no-replace hard link, retaining stage artifacts. An existing target is always refused, including identical bytes. No replace/overwrite branch is authorized by this slice.

**Tech stack:** Existing React/TypeScript hooks, Vitest, Tauri dialog2.4.2, Rust std filesystem and local offline Rust toolchain.

## Decisions and alternatives

Continuing managed-only export cannot satisfy the destination acceptance case. A general filesystem write/overwrite API would require a different persistence policy and failure/recovery proof. The selected create-only adapter reuses the qualified codec/readback path and makes source preservation follow from no-replace publication even for aliases or concurrent target creation. Save/working-copy ownership remains a separate master phase.

## 1. Baseline and backend create-only publication

Files: `smart-cut-quote/src-tauri/src/commands/cad_part_file.rs`, `cad_part.rs`, `smart-cut-quote/src-tauri/src/lib.rs`; evidence `debug_output/cad-mvp/dxf-destination-20261122/`.

- [x] Record source/protected/index/HEAD/native-checkpoint hashes after the precision checkpoint. Retain every dirty/untracked baseline file.
- [x] Read the installed dialog signatures and current Rust helper/test patterns. Read the actual Cargo lock and local tool wrapper before choosing build commands.
- [x] RED standalone Rust tests: new absolute `.dxf` target succeeds with exact bytes; existing same/different-byte target refuses unchanged; directory/missing parent/relative/non-DXF target refuses; concurrent attempts permit one publication without replacement. Keep stage/recovery files and disposable test directories as evidence.
- [x] Implement a separate selected-target helper. Validate request/content limits with existing policy, absolute path and `.dxf` extension, regular canonical parent and absent target; exclusively create a uniquely named stage, write/sync/verify it, hard-link to the exact new target, verify final bytes. Unlike the managed UUID retry path, any existing selected target returns an error.
- [x] Add a license-guarded Tauri command returning the actual final path/readback; register it without touching license/security/capabilities or native P0 source.
- [x] Run standalone helper tests12PASS, offline Cargo check/build exit0 using the discovered local `.tools` toolchain;29native/config source pins and executable SHA recorded. No install/old-executable fallback.

## 2. Destination picker and immutable export ownership

Files: `smart-cut-quote/src/components/mini-cad/dxfFileSession.ts`, `useCadFiles.ts`, focused file-flow/tab tests and any directly affected dialog mocks.

- [x] RED: picker Cancel performs no native read/create and retains source/baseline/Map/dirty/history/export receipt; a selected target invokes only the selected-copy command; managed quote copies retain their old command.
- [x] RED: a delayed picker result after Map/context/tab change, including A→B→A, is rejected before I/O; failed write/readback/verification never publishes a receipt or closes the dirty target.
- [x] RED: existing target errors and source conflict retain old path/dirty/history. Verify selected output through the actual `read_dxf_file` path and geometry/layer codec, with the captured immutable snapshot and exact context guard.
- [x] Add a destination-bound `DxfIO` adapter; avoid changing `DxfIO` implementations used by quote bridges. Use `save({filters:[{name:'ASCII DXF',extensions:['dxf']}],defaultPath:<new-copy-name>})` with a new-name suggestion, followed by the current check before `exportDxfCopy`.
- [x] Make `useCadFiles.exportCopy` select a destination, return `null` on cancel, and preserve the existing verified `CadExportReceipt`/close ownership behavior. Export still leaves the document dirty; selected output is a copy.
- [x] Run focused tests, inline review, full Mini CAD suite with sufficient per-test timeout for the existing ordered-history integration test, typecheck and plain production build on identical source pins.

## 3. Native acceptance and checkpoint

- [x] Additive frontend deployment, build/source hashes and a freshly built command-capable native executable. Earlier executable/artifacts retained.
- [x] Actual Save picker Escape and dirty-close picker Cancel; selected new-path command returns existing license network error, preserves geometry/history/path/dirty and retains close dialog; final Undo restores clean fixture. See [report](results/mini-cad-mvp/DXF-DESTINATION-2026-11-22.md).
- [ ] On disposable fixtures only: actual save picker Escape, new destination success/reopen, existing destination refusal with unchanged bytes, nonexistent-parent refusal if the dialog permits it, and dirty-close Export-copy Cancel/error retaining the target tab.
- [ ] Exercise explicit dirty-close Discard separately. Do not claim injected native R/R+1 or filesystem faults from mocked tests; retain their automated-only evidence unless an actual native harness observes them.
- [ ] Hash original input, existing target and output; compare geometry/resources on reopened output. Record stage files and recovery location for failed publication.
- [ ] Update the report, matrix, master plan and prepend `PROJECT_STATUS.md`, preserving its historical suffix. Production DWG Save, independent CAD/AUDIT, external corpus and clean-machine installation remain open until demonstrated.

Checkpoint:507frontend tests/typecheck/build,12Rust helper tests and full offline native check/build pass. Native56observations/42unique screenshot regions verify Cancel and the real guard failure. Successful selected output/reopen/existing-target UI acceptance remains BLOCKED_LICENSE (`127.0.0.1:8787/verify` network error). No output/stage created; original inputs and preexisting target unchanged. Continue remaining local acceptance/integration/release tasks without altering the guard.

Native test/build commands must be recorded in the evidence directory with the actual toolchain and manifest paths. Native P0 remains clean at its R42 commit throughout. This plan is not a completion claim.
