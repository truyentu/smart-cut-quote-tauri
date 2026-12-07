# Mini CAD — ineligible batch acceptance

2026-11-22. **MVP-ELIGIBILITY-01 passes within the qualified scratch/DXF command profile.** Original totals:20 PASS/10 NOT_RUN. All46 full function contracts remain NOT_RUN. [Plan](../../plan-mini-cad-eligibility-acceptance.md).

## Native evidence

Corrected HWND4195862 opened the previously qualified `source-layers-20261122/fixtures-qualified/locked.dxf` through the real picker, inventory and explicit confirmation in a separate tab. SHA256 `490f78b3b8c85483fd7417e7830aa80b30ed9548a46e09f556195ccd9e61f233`. Four local IDs dxf:14/15/16/17; current0; CUT On, not Frozen and Locked.

An eligible LINE color change to#0000ff was applied once and Undone, establishing a clean source with a real Redo branch. Selection then combined editable LINE14 and locked CIRCLE15.

| Attempt | Observed result |
|---|---|
| Move, Copy, Delete | Each explicitly refuses the complete batch with “Không thay đổi đối tượng nào”.4 entities/2 selected, clean, Undo disabled/Redo available. |
| Rotate Preview | Refuses locked batch with “Không sửa một phần”; no candidate, Apply disabled. Active form temporarily disables toolbar Redo; Cancel restores it. |
| General Properties | Dashed draft/Apply refuses the complete selection with “không sửa một phần”. Source stays clean. Cancel restores displayed ByLayer and Redo availability. |
| Redo after refusals | Reapplies only the valid LINE color transaction. Same dxf:14, endpoints10,20→50,20, layer0, ByLayer linetype/weight. |
| Final Undo/inspection | LINE restores#a4e7c2 with original endpoints/style; CIRCLE15 remains CUT/ByLayer, center95,35/R12. All four IDs retained. |

Disposable tab closed cleanly. Both existing source windows retained:4 entities/0 selected, clean, CUT, Undo disabled/Redo available; corrected506%, original635%. Advanced closed and command input empty. Original source SHA remains `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e`.

## Focused command evidence

`maintained-guards.log/json`:109 tests in6 files PASS, covering session, Layers, Transform, advanced Properties/runtime and DXF file session. Current372 source pins unchanged.

`fixture-guards-corrected.log/json`:7 additional evidence-only probes PASS on the actual locked fixture using real parser, session, controllers and store. Across refused Move/Copy/Delete, Rotate/Mirror/Scale, general Properties and Match they require the exact same Map, layer document, individual entity objects, Undo stack and nonempty Redo stack references. A successful Redo then restores original entity references and content. An intentionally unsupported entity causes export refusal before read/create I/O, retaining all session references. Native unsupported-source inventory rejection remains the earlier bounded evidence in FINAL-LOCAL/DXF-ROUNDTRIP; no new native export publication is claimed.

The first probe version passed all refusal-identity assertions, then failed6 final traversal assertions by incorrectly requiring container Map identity after intentional Undo/Redo. `ScratchCommand.snapshot` deliberately uses `copyLayerMap`; the corrected probe compares traversed Map contents and exact entity references. Strict container identity assertions across refusals remain intact. Initial test bytes and failure log are retained; this was an evidence-helper error, with no product change.

## Integrity and limits

Evidence: `debug_output/cad-mvp/eligibility-20261122/`.56 observations,35 attempts/33 observed completions/2 retained errors;32 images with32 distinct contents. File-name set_value reported unavailable cached element; source dropdown coordinate input was rejected over a secondary WebView. Official window inventory/rehydration/activation/capture and keyboard actions recovered both. No terminal/Chrome UI automation. Accessibility may lag; settled snapshots and displayed frames were used without replaying mutations.

`node debug_output/cad-mvp/eligibility-20261122/audit.cjs --docs` verifies the current observations and tests,372 source/29 native/551 protected/15 older pins, clean R42, HEAD/index, all qualified inputs, executable/assets/output/review/prior checkpoint chain/images and exact historical status suffix. See `verification.json`.

This accepts the original M2 all-or-nothing requirement using native locked-batch refusals plus the explicitly permitted focused unsupported/locked command tests. It does not certify every live mutation family, hidden metadata, independent native DWG identity, selected destination publication, license/DB integration, fault/R+1 interleavings or production Save. Native UI exposes geometry/style/IDs; internal reference assertions are model evidence.

No product/build/deployment changes or whole-product rerun. Previous509 MiniCAD tests/typecheck/plain build retain their identical-source scope; historical whole-product654 PASS/28 known DB-init failures remain unresolved. No export/output/stage/DB/source write, agents, staging, commit, install or cleanup. The master objective remains incomplete.
