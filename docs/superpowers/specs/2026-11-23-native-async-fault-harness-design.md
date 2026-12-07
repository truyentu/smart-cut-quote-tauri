# Native async fault harness design â€” 2026-11-23

Status: **Approved and implemented (Approach A); native-command harness evidence recorded 2026-11-23.**

## Goal

Provide repeatable evidence for four currently unexecuted MiniCAD async durability branches:

1. Native deferred Open Aâ†’Bâ†’A completion ordering.
2. Native corrupt returned/readback bytes.
3. Partial-write and disk-full behavior before publication.
4. Crash durability during Save/Export.

The harness must prove source preservation, managed-target preservation, staged-file handling, session/history ownership and retry behavior. It must keep the production binary free of a user-callable fault-injection command.

## Constraints and evidence boundary

- Production Tauri commands and the public frontend API keep their current behavior and signatures.
- Fault plans exist only in test code or a test-only harness binary compiled from the same native modules.
- Tests use temporary disposable directories and generated DXF bytes. They do not touch the userâ€™s open QA files, alter ACLs, fill the real disk, or kill the production MiniCAD process.
- Evidence labels distinguish `native-command/harness` from `frontend orchestration`; harness PASS does not become native GUI PASS.
- Existing Windows sharing-fault acceptance remains a separate PASS and is not replaced by these cases.

## Recommended architecture

### 1. Native I/O seam

Refactor the internal persistence implementation behind a small Rust trait or generic operation boundary covering:

- stage creation and byte writes;
- stage flush/sync;
- stage verification/readback;
- final create-only publication or managed replacement;
- final target readback.

The production implementation delegates directly to the current filesystem and `ReplaceFileW` code. The seam is private to the Rust module and is not registered as a Tauri command.

### 2. Test fault plan

Under `cfg(test)` or a test-only harness target, inject a deterministic plan with named phases:

- `BeforeRead`, `AfterInventory`, `AfterStageWrite`, `AfterStageSync`, `BeforePublish`, `AfterPublish`, `BeforeFinalReadback`, and `AfterFinalReadback`.
- Actions: defer until released, return an error, return corrupt bytes, truncate staged bytes, or terminate only the harness child process.

The plan records phase, request ID, path, target bytes before/after, stage path, and whether publication was attempted. No environment variable or command in the shipped app activates it.

### 3. Deferred Aâ†’Bâ†’A harness

Use a test-only deferred reader/command adapter around the native read operation. Start requests A, B, then A; release completions in an intentionally adversarial order. Assert that the frontend/session ownership guard accepts only the final active request and never publishes a stale document or tab. The same scenario is run through the native command seam and the existing `useCadFiles` deferred tests, with separate evidence columns.

### 4. Corrupt readback and partial-write harness

Run Save and Export against a temporary managed target. Inject corruption or truncation after stage write, after publication, and during independent final readback. Assert:

- a failed operation never marks the live revision clean;
- source receipt, baseline, entities, layers, history and dirty tab remain intact;
- a create-only Export never replaces the source;
- a managed Save never publishes a corrupt final target as a successful receipt;
- a retry can succeed after the fault is released;
- recovery stage paths and bytes are recorded for inspection.

For disk-full semantics, the harness returns an `io::ErrorKind::WriteZero`/`Other` equivalent at the staged write or sync boundary instead of consuming real disk space. The test verifies the same preservation invariants and labels this as simulated native filesystem failure.

### 5. Crash-durability subprocess harness

Compile a test-only child executable or test binary that runs one persistence operation in a temporary directory. At each crash phase it exits immediately after the phase boundary. The parent process then inspects the directory without opening the production app.

Required assertions:

- crash before publication leaves the original managed target byte-identical and leaves an inspectable stage or no target change;
- crash after successful atomic replacement leaves either the old complete target or the new complete target, never a partial target;
- a later retry/readback can classify and recover the stage safely;
- Export crash never modifies the source.

The child is killed/exits only inside the test harness. No live MiniCAD window or user file is terminated.

## Test matrix

| Case | Harness layer | Expected result |
| --- | --- | --- |
| Aâ†’Bâ†’A deferred read, stale B released last | Rust seam + existing frontend deferred test | Final A only; stale B cannot publish |
| Corrupt returned receipt | Rust seam | Operation rejects; live source/baseline/history remain |
| Corrupt final readback | Rust seam | Receipt rejected; target corruption recorded; retry remains possible |
| Truncated stage/write-zero | Rust seam | No clean publication; original target/source preserved |
| Crash before stage sync | Child process | Original target unchanged; no partial target |
| Crash before publish | Child process | Original target unchanged; stage classified |
| Crash after atomic publish | Child process | Complete old or complete new target; never partial |
| Export crash at each phase | Child process | Source unchanged; destination either absent or complete |

## Verification and artifacts

Run focused Rust harness tests, focused frontend async tests, then the MiniCAD component suite and TypeScript check if production files change. Save logs and JSON assertions under `debug_output/cad-mvp/native-async-fault-harness-YYYYMMDD-HHMMSS/`.

The evidence report must include executable/toolchain, test profile, temporary root, phase, request ID, target/stage hashes, before/after bytes, exit code, and classification (`PASS`, `PARTIAL`, `NOT_RUN`, `BLOCKED`). A self-review must confirm no production fault command, license/config change, user-file mutation, disk filling or process kill outside the child harness.

## Risks and limits

- A Rust seam proves native persistence behavior at the command/module boundary; it does not prove the Windows GUI event loop or native picker timing.
- Simulated `WriteZero` and corruption are deterministic fault models, not proof that every Windows filesystem failure behaves identically.
- Crash tests prove atomicity and recovery for the tested phase boundaries and filesystem, not power-loss guarantees for every hardware/storage device.
- Native DWG/AUDIT and production signing remain separate gates.

## Acceptance definition

This design is accepted when every row above has a fresh artifact and explicit outcome, all PASS rows preserve source/target/history invariants, and any untestable OS-specific behavior is clearly labeled rather than inferred. The project remains incomplete until the independent DWG/AUDIT and production gates are also resolved.