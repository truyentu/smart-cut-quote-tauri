# Mini CAD — Match all fields and layer view

Date: 2026-11-22. Bounded native acceptance on corrected HWND4195862, existing four-types.dxf. No product, build or deployment change.

## Observed result

| Workflow | Evidence and result |
|---|---|
| Match | ARC dxf:16 supplies layer CUT, color #0000ff, linetype Continuous and lineweight 0.13 to LINE dxf:14 and closed Polyline dxf:17. All four default fields checked in the displayed form. |
| Preview | Recap contains two separate candidates. Source remains clean with original destination styles. Removing the Polyline destination clears recap and disables Apply. Restoring selection requires a fresh Preview. |
| Apply/history | One Apply changes both destinations. Individual Properties inspected after Apply and Redo: LINE10,20 →50,20; Polyline4 vertices, closed, first120,20. Same full local IDs. One Undo returns to clean source; Redo reapplies all four fields. |
| View masks | Isolate0+CUT, replace with CUT, Restore, isolate0, Restore. CUT lists only15/16/17;0 lists only14; Restore lists all four. Current layer stays CUT; entity count4; no dirty or history mutation. Restore retains the remaining selection without reviving deselected objects. |
| History after view changes | Redo still reapplies Match to the pair; Undo restores originals. Final individual LINE and Polyline geometry/style inspected again. |
| Final state | Corrected and original windows retained:4 entities,0 selected, clean, CUT, Undo disabled/Redo available. Advanced closed, Select idle and command input empty in corrected window. Zoom506% corrected/635% original. |

Final LINE: layer0, explicit#a4e7c2, ByLayer linetype/weight. Final Polyline: CUT, all three style fields ByLayer. Source disk SHA256 remains `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e`.

## Traceability and limits

Evidence directory: `debug_output/cad-mvp/match-view-20261122/`.

- `live-observations.json`:59 observations; `actions.json`:38 attempts,37 observed completions,1 retained rejected/unknown input.30 image files with30 distinct contents.
- Preview: `match-foreground-recovered`, `match-invalidated-settled`, `match-fresh-preview-settled`.
- Apply/history: `match-line-properties`, `match-poly-properties`, `match-undo-clean`, `match-redo-line-properties`, `match-redo-poly-properties`.
- Masks: `view-select-cut-only` records combined mask after the prior action; `view-cut-mask-settled`, `view-restore-all-settled`, `view-isolate-layer-zero`, `view-restore-from-zero`.
- Final restoration: `final-line-properties`, `final-poly-properties`, `final-corrected-clean`, `final-original-retained`, `final-corrected-foreground`.

The accessibility tree can lag one action; settled observations and displayed frames were used without replaying mutations. The first source-dropdown click was rejected because another WebView was under the point. Official inventory, unique window rehydration/activation and fresh capture recovered it; keyboard selection then confirmed ARC. A node kernel reset reported that its pending code was not executed. The first post-reset frame was occluded by Chrome9Router; it is retained, while `match-foreground-recovered` supplies the unobstructed CAD frame. No Chrome or terminal UI was automated.

Audit initially counted source raw JSON together with two destination rows. The corrected assertion scopes its count to the candidate recap; `audit-correction.json` records this audit-only error. Prior preparation/baselines and observations were retained.

Fresh `node debug_output/cad-mvp/match-view-20261122/audit.cjs --docs` checks372 source pins,29 native build pins,551 protected pins,15 older protected files, HEAD/index, clean R42 worktree, inputs/outputs/executables/assets/review artifact, preceding checkpoint chain, image hashes, historical status suffix and current observations. See `verification.json` for the result.

Native UI exposes Polyline count/closed/first point, not every vertex or internal object references. This slice supplies bounded F-MATCH-GENERAL/F-LAYER-ISOLATE-VIEW/F-ADVANCED-LIFECYCLE evidence. It does not certify all field subsets, locked/hidden targets, all interleavings or native DWG identity. Prior model evidence keeps its separate scope.

Original matrix remains **19 PASS /11 NOT_RUN**. All46 complete function contracts remain NOT_RUN. No full suite rerun for this evidence-only slice; previous509 MiniCAD tests/typecheck/plain frontend build retain only their identical-source scope. Whole-product654 PASS/28 known DB-init failures are historical.

No export, new destination/stage, DB write, source write, native/security/license modification, agents, staging, commit, install or cleanup. Selected publication/license/actual DB, standalone clean-machine, native DWG corpus/private context/regeneration/admission/loaded graph/Save gates remain incomplete. User has no additional external CAD; existing Rust toolchain is available.
