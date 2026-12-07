# Native DWG admission handoff — 2026-11-22

Local verification on 2026-11-22 completed: **378 Rust tests PASS, 0 failed, 0 ignored** across 60 test-result summaries; **122 Python tests PASS**, exit 0. These historical results were not rerun on 2026-11-23 because the native worktree source is unchanged. Rust 1.100.0 uses the already installed sibling `.tools` toolchain; no installation or network fallback was used.

Evidence: `debug_output/cad-mvp/final-finish-20261122/native-rust-tests.log`, `native-python-tests.log`, `native-head.txt`, `native-status.txt`. The native worktree is at R42 `d694e51ff33e9fc8f19c6af00bd8b2ad194908ec`; local tests do not certify independent preservation.

## Reproduction

Cwd: `.worktrees/cad-p0`.

```powershell
python scripts/cad-p0.py test --manifest-path crates/cad-p0/Cargo.toml --locked --offline -- --test-threads=1
& './debug_output/CP2-R33-renderer-venv/Scripts/python.exe' -m unittest discover -s scripts/tests -p 'test_cad_p0_*.py' -v
```

Retain new logs under a unique run directory; do not overwrite earlier evidence or run report generators over frozen snapshots.

## External handoff checklist

Required missing corpus groups remain `r2018-geometry`, `r2018-annotation`, `r2018-opaque`, `r2013-metadata` (2/6 groups currently available). For every supplied specimen record provenance/license, source version, source SHA-256, expected native inventory and dependencies.

An independent licensed CAD/evaluator must record application/version/build; inspect the original; open-save-reopen both no-op and declared-edit copies; run AUDIT without silently repairing away evidence; compare geometry/styles/text/font/layout/annotation/private-context/DIMASSOC/companion/BTag/regeneration behavior. Retain output hashes, diagnostics, audit findings and exact declared/unexpected diffs. Use the existing native plan and CP2-R42 contract as the oracle; successful parsing/rendering is insufficient.

The user has already confirmed no independent CAD environment is available. External preservation/admission remains **BLOCKED**. Do not enable native DWG editing/production Save, relax coverage policy, purchase/install an evaluator or ask for the same unavailable machine again. The full native plan remains `docs/plan-mini-cad-p0-native-dwg.md`.

## 2026-11-23 recheck

HEAD remains R42 `d694e51ff33e9fc8f19c6af00bd8b2ad194908ec`; no native worktree source modification was found. Existing `CP2-R42-verification.json` and `CP2-R42-provenance-final-report.json` retain blocked Save/loaded-transaction admission and `production_eligible: false`. Corpus coverage remains 2/6 groups. Fresh 14-test application DXF persistence verification and successful DXF Save/reopen are separate evidence and cannot certify DWG preservation. G4/G5 remain BLOCKED.
