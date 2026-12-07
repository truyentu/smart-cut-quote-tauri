# SSD cleanup review — 2026-11-23

**Read-only audit. No file was deleted and no cleanup was authorized/executed.** Scope: `C:/Users/Kamira/Documents/Coding_project/smart+quote`. Evidence: `debug_output/storage-audit-20261123/`.

## Measured scope

Scanned 323,692 files, approximately **39.59 GiB logical size**: repository 37.15 GiB plus sibling tools 2.44 GiB. Disk C had approximately **205 MiB free** at the end of the scan; this changes with other activity. One long-path stat error occurred in a Cargo registry test snapshot, outside every proposed cleanup directory. The primary six-directory verification completed with zero errors. Reparse entries were skipped rather than followed.

The proposed primary group is valid, with a correction to the estimated space saving: **16.523 GiB logical size, approximately 15.311 GiB of unique file bytes releasable** when removing all six paths together. This is still an estimate rather than measured freed clusters. Internal duplicate hardlinks account for about 0.212 GiB; approximately 1.000 GiB remains referenced through links outside the group. The earlier 16.5 GiB figure is a file-size total, not guaranteed free-space gain.

## Recommended primary scope

All paths below are relative to the repository root, not to the parent `smart+quote` folder.

| Directory | Logical GiB | Assessment |
| --- | ---: | --- |
| `smart-cut-quote/src-tauri/target/debug/build` | 6.077 | Generated Cargo/build-script artifacts; reproducible |
| `smart-cut-quote/src-tauri/target/debug/incremental` | 0.543 | Incremental compiler state; reproducible |
| `debug_output/cad-p0-target/debug/build` | 3.111 | Generated Cargo/build-script artifacts; reproducible |
| `debug_output/cad-p0-target/debug/incremental` | 1.335 | Incremental compiler state; reproducible |
| `debug_output/dxf-destination-native-target/debug/build` | 3.240 | Generated Cargo/build-script artifacts; preserve adjacent EXE/deps/resources |
| `debug_output/standalone-native-target/debug/build` | 2.218 | Generated Cargo/build-script artifacts; preserve adjacent EXE/deps/resources |
| **Total** | **16.523** | **Estimated released file bytes: 15.311 GiB** |

Checks for all six: absolute paths resolve inside the repository; no reparse parent; Git-ignored; zero tracked files; zero files among the 547 MiniCAD baseline pins; no nested reparse entries. They contain 48,165 file directory entries. Current process checks found no Cargo/rustc/link/build/test jobs, and module inspection of the running dev app/workerd succeeded without finding modules loaded from these directories. Recheck these conditions immediately before any future deletion.

`fsutil hardlink list` independently confirmed examples: a 215 MiB PDB and older EXE files in `build/.../out` share their data with files directly under `debug/`. Removing only the selected names preserves the outside names and explains the lower space saving. This audit does not propose removing the outside files or deleting by extension.

Deleting generated build state does not edit source, stored license state or test reports, but makes later Cargo commands recompile. Directly removing `build`/`incremental` can leave other Cargo metadata referring to generated paths until the next build refreshes them; the next supported build/check must be verified before a new acceptance claim. This audit does not run a rebuild while the disk is almost full.

## Smaller optional scope

- `debug_output/dxf-destination-native-target/debug/incremental`: about **0.108 GiB**, zero tracked/baseline-pinned files and zero reparse entries in the scan. This is additional reproducible state, separate from the primary six paths.
- Parent-project `.tools/npm-cache`: about **0.486 GiB** of package-download cache. Lower priority because retaining it helps reinstall dependencies without downloading them again. Stop npm install/build activity before clearing it. This is not `node_modules` and not the Rust toolchain or Cargo source registry.

The quoted user-wide Chrome/Windows/NVIDIA/VS Code/pip/download cache estimates were not re-audited in this project-scoped pass. They are not included in the approved-or-proposed primary manifest or its space estimate.

## Keep

- `debug_output/cad-mvp` (about 1.15 GiB): test reports, fixtures, served frontend, new development executable, signed license cache, issuer credentials, local D1/KV state and launch scripts. The current app runs from its license diagnostic subfolder.
- `license-server/node_modules`: the running Worker uses `workerd` from here. Do not remove it as part of npm-cache cleanup.
- `.worktrees/cad-p0` (about 10.13 GiB): active native worktree, about 7.84 GiB debug/research evidence and 2.28 GiB docs/reference material. The large `debug_output/cad-p0` here contains many captured runs; it is not one of the proposed Cargo target folders.
- `docs/results`, approved specs, source, fixtures, Git metadata and release installers.
- `debug_output/inspire-browser` (about 2.42 GiB): many captured reference/review runs; no evidence-retention audit was performed, so it is excluded.
- Rust toolchain and Cargo registry/git source caches in sibling `.tools`: needed for the existing offline builds.
- Existing `node_modules` trees. Root Git reports **641 tracked files under `node_modules`**; indiscriminate dependency cleanup would discard tracked/local project content. App/workspace packages also use these installed dependencies.

No system-file cleanup, pagefile/hibernation change or deletion of Windows component stores is part of this review.

## Prevent regrowth

Multiple Cargo targets retain repeated dependencies, generated libraries and debug symbols. One static library under the older main target is approximately 1.11 GiB by itself. This explains why the build footprint is much larger than the 27 MiB development EXE.

For future development, reuse one chosen target per compatible toolchain/profile instead of creating a new target for every acceptance slice. Use `cargo check` for compile-only feedback when a runnable artifact is unnecessary; preserve the existing low-debug-info development profile. Consider setting `CARGO_INCREMENTAL=0` for future capacity-constrained runs, accepting longer recompilation. These are recommendations only; no build/source configuration was changed by this audit.

Do not run a blanket `cargo clean`, remove the whole `debug_output`, prune the active worktree or delete files by `.exe/.dll/.lib/.pdb` extension. The machine-readable manifest limits the proposed primary cleanup to the six exact directories above and records that user deletion approval is still absent.
