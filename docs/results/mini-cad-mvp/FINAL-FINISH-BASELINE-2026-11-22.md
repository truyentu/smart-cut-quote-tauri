# MiniCAD final-finish baseline — 2026-11-22

Inline execution selected by the user. Existing branch `codex/mini-cad-completion-20261122` and dirty/untracked work are retained. No agents, staging, commits, installs or cleanup.

## Baseline provenance

- `debug_output/cad-mvp/final-finish-20261122/baseline-git-status.txt`: actual branch and full working-tree status before execution.
- `baseline-hashes.json`: 547 SHA-256 pins for MiniCAD source/tests, backend commands/config, approved contracts, matrix and two `four-types.dxf` fixtures.
- `baseline-matrix.json`: full matrix snapshot; 30 original cases, 20 PASS / 10 NOT_RUN; 46 full contracts NOT_RUN.
- Installed test runner: Vitest 4.1.1; Node 24.22.3 in sibling `.tools`. CLI supports `--maxWorkers=1 --no-file-parallelism`; old `poolOptions` commands in the initial plan were corrected before use.
- Existing source/native worktree is retained; creating a fresh worktree would omit the untracked MiniCAD implementation.

Historical checkpoint results: Selection/Snap 20/20; File/session acceptance 47/47; destination/workspace 21/21; typecheck and plain build exit 0. These are distinguished from fresh final-finish runs.

## Execution ledger

| Task | Initial state | Evidence required to close |
| --- | --- | --- |
| 0 Baseline | PASS | Status snapshot, 547 hashes, matrix snapshot and this scope review |
| 1 Automated suite | IN_PROGRESS | Full 42-file suite, TypeScript and plain build with actual exit codes |
| 2 Selection/Snap | NOT_RUN for remaining native branches | Observable native override reset/cancel, Shift-held, hover/drag, viewport/DPI evidence |
| 3 File/session | Automated evidence exists; native faults NOT_RUN | Fresh maintained acceptance; native controlled fault/revision evidence requires supported injection |
| 4 Curves/Transforms/Layers | Bounded historical evidence exists | Reconcile existing accepted branches; full contract/identity gaps remain explicit |
| 5 DXF publication | Backend covered; native successful publication NOT_RUN | Selected output/reopen/hash, existing-target and missing-parent refusals |
| 6 Save/Save As | BLOCKED by Task 5/admission | Verified persistence before saved-marker/path/close changes; do not relabel Export |
| 7 Native DWG | BLOCKED for independent admission | External corpus/evaluator/AUDIT; local diagnostics are supplementary |
| 8 SmartCut integration | Local/mock tests exist; native DB NOT_RUN | Non-default settings plus actual licensed database readback and restart |
| 9 Production release | BLOCKED for release prerequisites | Production configuration/signing, independent installation, resources and CAD reopen |
| 10 Overall completion | INCOMPLETE | All required gates satisfied, matrix/report/status consistent |

PASS requires direct evidence for the exact asserted profile. NOT_RUN means missing verification; BLOCKED identifies the unavailable dependency; FAIL means an observed mismatch. A bounded native observation does not accept an entire frozen function contract.

Scope remains the approved File/session, Selection/Snap/History, Draw, Modify, Transforms and Layers workflows. No Text/Dimension/Hatch/Block/Fillet/Chamfer/Array/Stretch expansion. Do not weaken native preservation or license/security policy. Never treat local editor UUIDs as native DWG graph identity.
