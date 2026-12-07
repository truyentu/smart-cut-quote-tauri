# Mini CAD curve creation acceptance — 2026-11-22

Bounded native scratch acceptance now covers ARC 3P clockwise major arc, CIRCLE 2P, CIRCLE 3P, invalid candidate refusal, Back, Cancel, active-tool Undo and three committed transactions through Undo/Redo. Geometry and full local editor UUIDs were inspected through the actual UI. No product code/build/config change in this slice.

[Plan](../../plan-mini-cad-curve-creation-acceptance.md) | [Master](../../plan-mini-cad-completion.md). Evidence: `debug_output/cad-mvp/curve-creation-20261122/`.

## Actual geometry and history

The existing corrected native HWND4195862 created disposable Drawing4 while retaining its clean `four-types.dxf` tab and Redo. Each final-point Preview retained the previous entity count; Accept added exactly one object and returned to Select.

| Operation and input | Inspected result | Full local UUID |
| --- | --- | --- |
| ARC 3P Start10,0 → Through0,-10 → End0,10 | Preview center0,0/R10/CW270°. Committed native CCW90°→0°, sweep270° | `d7270f78-12d5-49c9-82e5-3a43748ad333` |
| CIRCLE 2P 30,0 → relative `@20,0`, then polar `@20<0` | Both Preview center40,0/R10; committed center40,0/R10 | `0905796e-6bdb-427d-8ec1-6f35d69f3b30` |
| CIRCLE 3P 70,0 → 60,10 → 50,0 | Preview and committed center60,0/R10 | `90a31e46-cc16-4d0b-a0ec-25fce29024ec` |

Properties retain raw layer0/color#a4e7c2/linetypeByLayer/lineweightByLayer. One Undo of the first ARC returns empty clean, one Redo restores identical UUID/native angles/geometry. After all three creations, three Undo give counts3→2→1→0clean; three Redo restore1→2→3 and the same ordered UUID set. Properties after Redo show the expected ARC and circle geometry. No extra committed history resulted from invalid candidates, Preview, Back, inspector/selection or Cancel.

## Refusal and lifecycle observations

- ARC End(-10,-20), collinear with the two accepted points: Accept disabled, no geometry Preview/entity. Explicit command submission shows the curve diagnostic and preserves Start10,0/Through0,-10. Changing validEnd0,10 to invalidEnd(-10,-20) removes the previously visible CW270° Preview.
- CIRCLE 2P repeated endpoint30,0: Accept disabled, accepted first endpoint retained. Back from valid relative candidate clears only candidate/Preview, preserving first endpoint. Polar input then reconstructs the same center/radius and commits.
- CIRCLE 3P third point50,20 collinear with70,0/60,10: Accept disabled, no extra object; both earlier accepted points retained. Correcting to50,0 yields the expected circle.
- With three committed objects, starting ARC and accepting one transient point90,0, then toolbar Undo, cancels only the transient command and leaves all three objects.
- After three committed Undo to emptyclean, start ARC, accept90,0, Back removes the accepted buffer point, Cancel returns idle/emptyclean with Redo available. Three Redo still replay only the original three curves and restore the original UUIDs.

CW major branch is accepted within this analytical example. Native CCW creation, reordered CIRCLE3P, numerical tolerance/range boundaries, broader snapping/held-input permutations and new-commit redo-branch invalidation were not executed in this slice. Existing model tests remain supplementary; no hidden Map/native graph claim is made.

## Evidence integrity and final state

80 observations, 69 observed input actions, zero input errors, 32 screenshot paths/31 distinct contents. Initial Node runtime inactivity reset explicitly executed no code. Several immediate accessibility captures lagged visible UI; fresh observations resolved them before the next dependent input. Original-session screenshot78 was occluded; official activate_window/fresh capture79 recovered. No unknown mutation was replayed.

The first slice audit failed because its new geometry parser included unrelated footer text in the final Properties term. Raw indentation diagnosis bounded the parser correctly; an overbroad final-inspector check was also corrected before rerun. A PowerShell inline-JavaScript diagnostic quoting failure is retained. `audit-correction.json` documents these verifier-only issues; product and UI evidence were unchanged.

Final three cleanup Undo return Drawing4 emptyclean; it closes without a dirty dialog. Corrected source HWND4195862 retains4clean/0selected/CUT/506%/Selectidle/emptyinput/Advancedclosed/Undooff/Redoon. Original HWND525134 retains4clean/CUT/635%/Redo, observed separately; corrected window restored foreground. Source fixture SHA `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e` remains unchanged. No export, source write, database action or output/stage was performed.

`node debug_output/cad-mvp/curve-creation-20261122/audit.cjs --docs` checks analytical UI values, stable full local UUIDs, transaction counts, refusal/Preview/Back/Cancel/activeUndo, final sessions, all screenshot hashes and action observation references. It reuses the complete preceding preservation audit in memory, redirecting only its generated verification output into this slice; original prior audit/verification bytes are pinned and unchanged. This covers372frontend,28unchangednative+1previouslyacceptedresourceconfig,551protected/15older,HEAD/index/cleanR42,660tools/3resources,packages/payloads/EXEs/fixtures/outputs/assets/review and historical verification/ledger/images chain. New status preserves its exact prior suffix; matrices remain byte-identical.

Original totals remain **20 PASS / 10 NOT_RUN**, all46fullcontractsNOT_RUN. These observations add bounded F-ARC-3P/F-CIRCLE-2P/F-CIRCLE-3P/F-CURVE-INPUT/F-CURVE-LIFECYCLE evidence; they do not complete those entire contracts. Prior509MiniCAD/typecheck/plain frontend build retains unchanged-source scope; no unrelated tests/build rerun. Wholeproduct database failures remain historical/open. License/selected publication/actualDB, production build/signing/install/engines/cleanmachine and independent nativeDWG corpus/privatecontext/regeneration/loadedgraph/Save remain incomplete. User has no independent CAD; local Rust exists. No agents, staging, commit, installation, download or filesystem cleanup. Master incomplete.
