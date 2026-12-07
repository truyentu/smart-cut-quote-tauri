# MiniCAD inline final-finish execution — 2026-11-22

## Latest checkpoint — 2026-11-23

[DXF publication](DXF-PUBLICATION-RECHECK-2026-11-23.md) and [DXF Save/Save As core](SAVE-DXF-RECHECK-2026-11-23.md) now PASS for the bounded licensed development profile. Save includes native Cancel/retry, managed replacement, Undo/Redo, dirty-close Save and reopen/readback. Latest full MiniCAD: 44 files/527 tests PASS; TypeScript and frontend build exit 0; application DXF Rust persistence tests 14 PASS. Save source changes are intentional (9 drifted baseline pins plus new tests); historical all-pins-unchanged claims below are not current.

DWG remains BLOCKED at unchanged native R42 with corpus 2/6 and no independent CAD/AUDIT. Production script exits 1 at its missing-channel guard; signer, production service and clean target remain unavailable. Actual SmartCut database acceptance, remaining native faults/input and restart checks remain open. Matrix stays 20 PASS/10 NOT_RUN; 46 full contracts NOT_RUN. **Master incomplete.** Use the updated [gate ledger](COMPLETION-GATES-2026-11-22.md), not the historical reproduction assertion of zero source drift below.

## Historical execution — 2026-11-22

Executed the approved plan inline through all currently available local verification and dependency audits. **Master remains incomplete.** No product source/config/spec/fixture changed; no staging, commit, package installation, source Save/overwrite, deletion or agent delegation.

## Fresh results

- Full MiniCAD: **515/515 PASS**, 42 files, exit 0 with one worker and sequential file execution.
- TypeScript noEmit and frontend `build:plain`: **exit 0**, 13,446 modules.
- File/session acceptance: **47/47 PASS** in an isolated run. Initial concurrent run's 45 PASS/2 failures retained and investigated; no source or timeout adjustment.
- Actual-disk managed/selected copy backend: **12/12 Rust PASS**.
- Native bounded diagnostics: **378 Rust + 122 Python PASS**, 0 Rust failures/ignored; native R42 worktree remains clean.
- Final audit: **547/547 baseline pins unchanged**; original matrix unchanged at 20 PASS/10 NOT_RUN; all 46 full contracts NOT_RUN.

## Native progress

Recovered compact-window/accessibility geometry mismatch and opened Object Snap through screenshot-coordinate input. Selected Center override in a real LINE prompt, observed one-shot consumption to `Next point…`, then Escape preserved the original 4 entities/0 selected/CUT/504%/Select/empty command/Advanced closed/Undo disabled/Redo enabled state. Exact acquired WCS geometry was not committed/read back. This narrows the prior no-dialog uncertainty without an unsupported product fix.

Native selected-output attempt stopped at unreliable picker element-cache/focus; Escape canceled before Save. No native output was published and no fresh license-service success/error was observed. Other native sessions were not given input.

## Remaining gates

See [complete gate ledger](COMPLETION-GATES-2026-11-22.md). Native held-input/hover/DPI/fault/interleaving, selected output publication, Save capability, actual licensed database readback, independent DWG corpus/AUDIT, production configuration/signing and clean-machine installation are still NOT_RUN/BLOCKED. No full-profile or production completion claim is made.

The external DWG handoff and production prerequisite audit are prepared. Four missing corpus groups remain explicit; user already has no external CAD. Production/signing values were not invented. Disk headroom reached ~0.3GB under concurrent jobs and recovered to ~1.3GB; heavy follow-up runs should be sequential and production packaging remains gated.

## Reproduce audit

```powershell
python debug_output/cad-mvp/final-finish-20261122/audit-final.py
```

Expected: exit 0, `audit: PASS`, `master_complete: false`, source drift empty, native R42 clean and exact test/matrix counts. Evidence is under `debug_output/cad-mvp/final-finish-20261122/`; `verification.json` pins log hashes, `case-ledger.json` retains all 30 MVP rows and 46 full-contract requirements. Audit PASS means evidence integrity, not completed product acceptance.

## Later inline progress

2026-11-23: [Local development license](LOCAL-DEVELOPMENT-LICENSE-2026-11-23.md) provisions a user-authorized new localhost issuer with fresh Ed25519 credentials and local D1/KV. License activation/re-verification/signature/negative paths PASS; matching dev executable built separately, native AX `License active` and native online cache refresh observed. Original executable and all 547 baseline pins unchanged. This recovers the historical license-network prerequisite for the new dev profile; native DXF publication/readback remains NOT_RUN, Save and external gates open, matrix unchanged/master incomplete. Disk is critically low; no further heavy job started.

2026-11-23: [Snap/Cancel/Back](SNAP-CANCEL-BACK-2026-11-23.md) adds native Circle 2P Back/typed-candidate ordering, LINE Center refusal without a candidate, and Escape/Cancel retaining clean geometry and Redo availability. Focused regressions **59/59 PASS**, 3 files, exit 0. Original Circle prompt, exact command draft and compact window restored. No product changes or full-case promotion; master incomplete.

[Picker/Snap/history follow-up](PICKER-SNAP-HISTORY-2026-11-22.md) recovered exact File name entry/submission and obtained a fresh license-network refusal at `127.0.0.1:8787/verify`; no selected output. A separate source-identical tab verified committed Center snap Start `95,35` mm and empty-command Ctrl+Z/Ctrl+Shift+Z with the same UUID/exact geometry after Redo. The copy was restored clean, but a user-input guard stopped tab close; a fresh frame showed Circle first-point prompt with 4 entities. No subsequent input or license/config/product changes. All 547 source pins and matrix/full-contract counts remain unchanged; master incomplete. New evidence/audit: `debug_output/cad-mvp/dxf-picker-recovery-1795365243659/`.

## Selection/input follow-up — 2026-11-23

[Native report](SELECTION-INPUT-HISTORY-2026-11-23.md): repeated-click selection is idempotent; additive LINE/CIRCLE/ARC selection reaches three. With nonempty command text, Ctrl+Y/Ctrl+Shift+Z restores CAD history; first Ctrl+Z clears text, second undoes geometry. Exact LINE UUID/coordinates/styles match prior readback. Original Circle prompt/draft and four clean entities restored. Fresh focused tests 28/28 PASS in two files, exit 0; 547 baseline pins unchanged. No product change. Original matrix 20 PASS/10 NOT_RUN, all 46 full contracts NOT_RUN; master incomplete. External and unsupported-input gates remain open.

