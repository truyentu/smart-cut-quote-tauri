# Native async fault harness Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task with verification checkpoints. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add a test-only native persistence/deferred-read harness that verifies stale ownership, corrupt readback, simulated partial-write/disk-full and crash durability without adding a production fault command or touching user files.

**Architecture:** Keep the public Tauri commands and frontend `DxfIO` API unchanged. Extract the private filesystem phases in `cad_part_file.rs` behind a production filesystem backend and a `cfg(test)` fault backend. Add a `cfg(test)` deferred native-read adapter for command-order tests and use the existing test executable as a short-lived crash child so production binaries contain no fault controls.

**Tech Stack:** Rust 2021/Tauri 2 native module, Windows `ReplaceFileW`, Rust unit tests, Vitest 4.1.1/React session tests, Node 24.22.3, PowerShell evidence scripts.

---

### Task 1: Establish RED tests for native phase faults

**Files:**
- Modify: `smart-cut-quote/src-tauri/src/commands/cad_part_file.rs` test module
- Create: `smart-cut-quote/src-tauri/src/commands/cad_fault_harness.rs` (test-only module declarations and fault plan types)

- [x] **Step 1: Add failing phase-fault tests before changing production helpers.**

Add tests that call the planned private test backend entry point and intentionally reference the not-yet-defined helper `replace_existing_file_with_backend`. The tests must assert the required behavior:

```rust
#[test]
fn write_zero_after_stage_write_preserves_managed_target() {
    let dir = directory();
    let target = dir.join("managed.dxf");
    fs::write(&target, "old bytes").unwrap();
    let plan = FaultPlan::fail_once(FaultPhase::AfterStageWrite, FaultError::WriteZero);
    let result = replace_existing_file_with_backend(&target, ID, DXF, &plan);
    assert!(result.is_err());
    assert_eq!(fs::read_to_string(&target).unwrap(), "old bytes");
    assert_eq!(published_targets(&dir), vec![target]);
}

#[test]
fn corrupt_final_readback_rejects_receipt_and_keeps_source_bytes() {
    let dir = directory();
    let target = dir.join("managed.dxf");
    fs::write(&target, "old bytes").unwrap();
    let plan = FaultPlan::corrupt_once(FaultPhase::AfterPublish, b"corrupt disk bytes".to_vec());
    let result = replace_existing_file_with_backend(&target, ID, DXF, &plan);
    assert!(result.is_err());
    assert_eq!(fs::read_to_string(&target).unwrap(), "corrupt disk bytes");
    assert!(result.unwrap_err().to_string().contains("readback"));
}
```

The corrupt-readback test records that bytes already published are not rolled back; the session layer must reject the receipt. Keep all temporary directories under `std::env::temp_dir()` with a unique prefix.

- [x] **Step 2: Run only the new Rust tests and verify RED.**

Run from `smart-cut-quote/src-tauri` with the portable toolchain:

```powershell
$workspaceRoot = (Resolve-Path '../../../').Path
$toolRoot = Join-Path $workspaceRoot '.tools'
$env:CARGO_HOME = Join-Path $toolRoot 'cargo'
$env:RUSTUP_HOME = Join-Path $toolRoot 'rustup'
$env:RUSTUP_TOOLCHAIN = 'stable-x86_64-pc-windows-msvc'
$env:RUSTC = Join-Path $toolRoot 'rustup/toolchains/stable-x86_64-pc-windows-msvc/bin/rustc.exe'
$env:CARGO_TARGET_DIR = Join-Path $workspaceRoot 'smart-cut-quote-tauri/debug_output/dxf-destination-native-target'
& (Join-Path $toolRoot 'rustup/toolchains/stable-x86_64-pc-windows-msvc/bin/cargo.exe') test --locked --offline --lib cad_part_file write_zero_after_stage_write_preserves_managed_target -- --nocapture
```

Expected RED: compilation fails because the test-only fault plan/backend is not defined. Do not write implementation before recording this failure.

### Task 2: Implement the private native backend seam and phase fault plan

**Files:**
- Modify: `smart-cut-quote/src-tauri/src/commands/cad_part_file.rs`
- Create: `smart-cut-quote/src-tauri/src/commands/cad_fault_harness.rs`
- Modify: `smart-cut-quote/src-tauri/src/commands/mod.rs` only if the test module needs a private `#[cfg(test)]` declaration

- [x] **Step 1: Define the minimal test-only phase types.**

In `cad_fault_harness.rs`, define `#[cfg(test)]` types with no public/Tauri export:

```rust
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum FaultPhase { AfterStageWrite, AfterStageSync, BeforePublish, AfterPublish, BeforeFinalReadback }

#[derive(Clone, Debug)]
pub enum FaultAction { Error(io::ErrorKind, &'static str), Corrupt(Vec<u8>), Exit(i32) }

#[derive(Clone, Debug)]
pub struct FaultPlan { phase: FaultPhase, action: FaultAction, fired: Arc<AtomicBool> }
```

Provide `fail_once`, `corrupt_once`, `exit_once`, and `take(phase)` helpers. A plan must fire at most once and must not read process environment variables in production code.

- [x] **Step 2: Extract phase operations behind a private backend.**

Keep `create_part_copy`, `create_selected_copy` and `replace_existing_file` signatures unchanged. Add a private production `FsBackend` that performs the current `OpenOptions`, `write_all`, `sync_all`, verification, hard-link publication and Windows `ReplaceFileW` calls. Add a `#[cfg(test)]` generic `replace_existing_file_with_backend` that receives the fault plan and routes the same phase sequence through a `FaultBackend` wrapper.

The production wrapper must call the same implementation without a plan, so normal builds have no fault branch. Preserve current path validation, canonical parent handling, stage naming, error text and returned caller-facing path.

- [x] **Step 3: Run the new tests to verify GREEN.**

Run the focused command from Task 1. Expected: both new tests PASS. Then run the existing Rust module:

```powershell
& (Join-Path $toolRoot 'rustup/toolchains/stable-x86_64-pc-windows-msvc/bin/cargo.exe') test --locked --offline --lib cad_part_file -- --nocapture
```

Expected: existing 14 tests plus the new phase-fault tests pass, 0 failures.

- [x] **Step 4: Add RED/GREEN coverage for create-only Export and sync failure.**

Write tests first for `create_selected_copy_with_backend` (or the equivalent private generic helper): `AfterStageSync` and `BeforePublish` errors must leave the selected destination absent and the source fixture unchanged. Run the focused tests to observe RED, add the minimal backend routing, then rerun to observe GREEN.

### Task 3: Add deferred native read ordering and readback classification

**Files:**
- Create: `smart-cut-quote/src-tauri/src/commands/native_async_fault_harness.rs`
- Modify: `smart-cut-quote/src-tauri/src/commands/mod.rs` with `#[cfg(test)] mod native_async_fault_harness;`
- Test: `smart-cut-quote/src/components/mini-cad/__tests__/asyncFaultContracts.test.tsx` only if a missing frontend invariant is demonstrated

- [x] **Step 1: Write the failing native-command deferred A→B→A test.**

Create a test-only `DeferredNativeRead` with three request IDs, explicit release channels and a result ledger. Start A, B, A; release B last; assert the adapter reports completions in release order and the ownership reducer accepts only the final A. The test must fail until the reducer/adapter is implemented.

- [x] **Step 2: Implement the test-only deferred adapter and reducer.**

Keep `read_dxf_file` production behavior as direct filesystem read. The test adapter wraps the same command-result shape and feeds the existing revision/session ownership check; it is compiled only under `cfg(test)` and never registered in `invoke_handler`.

- [x] **Step 3: Run RED then GREEN and compare with existing frontend evidence.**

Run:

```powershell
& $cargo test --locked --offline --lib native_async_fault_harness -- --nocapture
& $node node_modules/vitest/vitest.mjs run src/components/mini-cad/__tests__/asyncFaultContracts.test.tsx src/components/mini-cad/__tests__/fileRequestOwnership.test.tsx --maxWorkers=1 --no-file-parallelism --reporter=verbose
```

Expected GREEN: native test ledger passes and existing frontend deferred tests remain green. Record separate classifications: `native-command/harness` and `frontend orchestration`.

- [x] **Step 4: Add corrupt returned/final readback tests.**

Exercise the native seam with a corrupt receipt and corrupt final bytes. Assert receipt rejection, source/baseline/history preservation at the session layer, target bytes recorded as already published, and retry success after a fresh non-faulted plan. Run focused Rust and Vitest tests.

### Task 4: Add subprocess crash-durability harness

**Files:**
- Modify: `smart-cut-quote/src-tauri/src/commands/cad_fault_harness.rs` test-only child/parent helpers
- Modify: `smart-cut-quote/src-tauri/src/commands/cad_part_file.rs` test module
- Create: `smart-cut-quote/src-tauri/tests/native_async_fault_harness.rs` only if unit-test child filtering cannot isolate the child reliably

- [x] **Step 1: Write failing parent/child crash tests.**

The parent test creates a temporary target and spawns the current Rust test executable with a single exact child test name plus `CAD_TEST_FAULT_PHASE`. The child runs one operation and exits with a dedicated nonzero code at `AfterStageSync`, `BeforePublish` or `AfterPublish`. The parent then asserts:

```rust
assert!(matches!(target_bytes(&dir), Some(ref bytes) if bytes == b"old bytes" || bytes == DXF.as_bytes()));
assert!(!is_partial_dxf(&target));
```

For Export, assert the original source remains byte-identical and the destination is either absent or a complete DXF. Run the new test before implementation and record RED.

- [x] **Step 2: Implement child phase exit only inside `cfg(test)`.**

The child reads the phase only in the test module, invokes the private backend, and exits before/after the selected phase. No production `main`, Tauri command, environment branch or shipped binary is modified.

- [x] **Step 3: Run crash tests and verify GREEN.**

Run the Rust module with `--nocapture`; expected: each phase test passes, target is always complete, and Export never modifies source bytes. Repeat once to ensure temp roots and stage names do not collide.

### Task 5: Evidence, full verification and gate reconciliation

**Files:**
- Create: `docs/results/mini-cad-mvp/NATIVE-ASYNC-FAULT-HARNESS-2026-11-23.md`
- Modify: `docs/PROJECT_STATUS.md`
- Modify: `docs/results/mini-cad-mvp/COMPLETION-GATES-2026-11-22.md`
- Modify: `docs/superpowers/plans/2026-11-23-native-async-fault-harness.md` checkpoints
- Evidence: `debug_output/cad-mvp/native-async-fault-harness-YYYYMMDD-HHMMSS/`

- [x] **Step 1: Run the complete focused matrix and capture logs.**

Run Rust harness tests, the 9-file async matrix, `npm exec tsc -- --noEmit`, and the full MiniCAD component suite with one worker. If production Rust or TypeScript files changed, run `npm run build:plain`; if only `cfg(test)` Rust code and docs changed, state why build was not required.

- [x] **Step 2: Write JSON assertions and hashes.**

Record toolchain paths, exit codes, phase/request/path, target and stage SHA-256, source hash before/after, child exit code, and classification for every matrix row. Verify all user QA/source pins remain unchanged.

- [x] **Step 3: Reconcile the gate ledger without overclaiming.**

Promote only native-command/harness rows with complete phase evidence. Keep GUI picker timing, Windows power-loss behavior, DWG/AUDIT and production gates separate. Do not change license guards or mark the overall project complete.

- [x] **Step 4: Run final self-review.**

Run `git diff --check` on changed docs/source, scan the plan for placeholder tokens, vague error-handling instructions and production fault-command strings, then inspect the final test counts and exit codes.
