# Mini CAD: curve direction and range checkpoint

Date: 2026-11-22. Scope: existing native corrected HWND4195862, disposable **Drawing5**, WCS XY / mm. [Plan](../../plan-mini-cad-curve-direction-limits.md) · [Master](../../plan-mini-cad-completion.md).

The bounded curve geometry/history checks below passed. **Zoom to fit for the maximum-radius circle did not fit the drawing** and remains a separate observed issue. This checkpoint does not accept the full Draw/View contracts.

## Native evidence

| Check | Observed result |
| --- | --- |
| ARC Start10,0 → Through0,10 → End0,-10 | Preview center0,0 / R10 / CCW270°. One Accept commits one ARC; Properties native CCW0°→270° / sweep270°. |
| Reordered Circle3P50,0 →70,0 →60,10 | Preview and committed center60,0 / R10, matching the preceding checkpoint's70,0→60,10→50,0 ordering. Distinct new local identity. |
| Circle2P first-1000000,-1000000; second1000000,1000000 | Both coordinate pairs are inside the coordinate range; computed radius is approximately1414213.56mm. Accept disabled, no geometry preview; command Enter refuses, retains first point, entity count stays2. |
| Endpoint1000001,0 | Accept disabled; command Enter refuses, retains first point, entity count stays2. No stale geometry preview. |
| Curve Back after re-entering invalid endpoint | First Back clears candidate text but retains accepted first point. Second Back removes first point. No entity/history commit. |
| Circle2P-1000000,0 →1000000,0 | Preview and committed center0,0 / R1000000 accepted; Properties confirms radius exactly1000000. |
| History | Three Undo transactions:3→2→1→0, clean scratch. Three Redo:0→1→2→3, same full local UUIDs, inspected geometry and styles. Final three Undo return to clean empty, then clean close. |

Local UUIDs (editor identities; no native DWG graph assertion):

- ARC: `3e8bdfaf-571a-41d3-9e96-bcab7ae8c671`.
- Circle3P: `46d86a49-ba9f-4e39-820f-65553db04106`.
- Circle2P maximum: `5e0e28f8-644b-4502-8ddc-846c86569966`.

All inspected styles: layer0, explicit `#a4e7c2`, linetype/lineweightByLayer. ARC geometry is also inspected during Redo/cleanup traversal; small-circle geometry during final Redo; maximum-circle geometry selected again after Redo. Canvas click added the small circle to the existing ARC selection; another click on the selected ARC retained both. Those observations remain in the ledger; the inspector checkbox explicitly removed ARC before reading Circle alone. They are not evidence for held-Shift selection.

## Open issue: fitting large valid geometry

Observation42 (`maximum-circle-zoom-fit`) records Zoom to fit reducing400% to10%, while no curve is visible. The million-mm circle is valid in the accepted geometry range; its boundary remains outside the viewport. Geometry acceptance uses Properties, not inferred canvas pixels. Preserve this as RED native evidence for a separate viewport investigation/regression/fix. No camera/product correction is included here.

## Evidence and preservation

Directory: `debug_output/cad-mvp/curve-direction-limits-20261122/`. `live-observations.json` contains60observations; `actions.json` contains59inputs, all returned with immediate refresh and zero input errors;29screenshots/26distinct contents. No runtime reset/recovery was needed. No application/config/build change or new automated product suite rerun; preceding509MiniCAD/typecheck/plain-build results are historical within identical source pins.

`audit.cjs` verifies the new observations, counts, diagnostics, preview/committed geometry, IDs/styles, history, images and source return. It executes the existing resource-map preservation verifier in memory, redirecting only its generated result into this directory. Prior verifiers/ledgers/images/reports and packages remain unchanged. Preservation covers372frontend source pins,29native/config pins (28native unchanged plus the previously accepted resource config),551protected files,15older artifacts,HEAD/index/nativeR42,660cached tools,resources,EXEs/packages/payloads and prior history. Initial guessed source lookup paths were absent; file inventory corrected subsequent reads. No product evidence was changed to address lookup diagnostics.

Corrected source returns to4clean /0selected /CUT /506% /Select idle /empty command /Advanced closed /Undo disabled /Redo enabled. Opened source SHA256 remains `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e`. Original other window received no input this slice; its previous checkpoint remains pinned, not freshly reaccepted here.

Run: `node debug_output/cad-mvp/curve-direction-limits-20261122/audit.cjs --docs`. Final result is recorded in `verification.json` with `passed:true` and `docsReconciled:true` after document reconciliation.

Matrix remains20PASS/10NOT_RUN; all46fullcontractsNOT_RUN. Lower radius/altitude/numerical permutations, held input/DPI/hover/fault/interleavings, selected publication/license/actualDB,production/install/engines and independentDWGgraph/Save remain incomplete. User has no externalCAD; local Rust exists. No agents/staging/commit/install/download/deletion/cleanup. Master remains active; next local work is the observed Zoom-to-fit issue.
