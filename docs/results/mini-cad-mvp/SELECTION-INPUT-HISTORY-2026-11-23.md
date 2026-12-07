# MiniCAD native selection and command-focus history — 2026-11-23

Result: **bounded native PASS; master incomplete**. No product, test or configuration changes. Original matrix remains **20 PASS / 10 NOT_RUN**, all **46 full contracts NOT_RUN**.

Evidence: `debug_output/cad-mvp/selection-input-followup-1795368153948/`. Official Computer Use Sky target window 329284, existing destination-native debug executable. Only the disposable `snap-history-copy.dxf` tab received CAD input; source tab and other native sessions remained open and untouched.

| Observed behavior | Evidence and boundary |
| --- | --- |
| Repeated LINE and CIRCLE clicks keep selection counts 1 and 2; adding ARC reaches 3 | `repeat-line`, `add-circle`, `repeat-circle`, `add-arc`, `command-focus`. Geometry remained four clean entities, Undo disabled/Redo enabled. Ordinary additive clicks only; Shift removal/toggle not tested. |
| Ctrl+Y with nonempty command `abc` restores the CAD transaction and retains `abc` | `nonempty-ctrl-y-settled`: 5 dirty entities/0 selected. |
| First Ctrl+Z clears the command draft without removing geometry; second Ctrl+Z undoes the transaction | `nonempty-ctrl-z-settled`: 5 dirty entities, empty draft. Subsequent `draft-for-shift-redo`: 4 clean entities. |
| Ctrl+Shift+Z with `abc` restores the same transaction | `pick-restored-line` and `redo-exact-readback`: five entities and retained draft. Advanced Geometry readback exactly matches the earlier picker/history evidence. |
| Exact restored LINE identity, geometry and styles | UUID `d9141557-3464-4b00-9a0b-cb674e166269`; Start `95,35`; End `75.13475177304964,54.74822695035459`; CUT; raw color/linetype/lineweight ByLayer; effective color `#ff0000`. |
| Original user context restored | `clean-history-settled`: four clean entities/0 selected/Undo disabled/Redo enabled before starting Circle. `final-restored`: Circle Center/R first-point prompt, CUT, Advanced closed, 357×932, exact unsubmitted draft `Inline Execution — thực hiện tuần tự trong session này.` |

CAD Undo/Redo before the typing guard in `MiniCad.tsx` is intentional. `session.undo()` clears an input draft before document Undo; idle Select `session.redo()` permits document Redo and retains the draft. The earlier keyboard-focus report already accepted Ctrl+Y with text. This run adds nonempty Ctrl+Shift+Z, exact geometry/UUID readback and the two-stage Undo observation. No confirmed product defect was found; no behavior change was made.

Immediate AX trees sometimes lag the accompanying screenshot by one action. The audit uses the later, already captured observations listed above; no input was replayed to refresh AX. An initial maximize attempt was rejected by the user-input guard; a fresh observation preceded the subsequent successful maximize. The action log retains that recovery and 24 returned input actions. Compact typing focus was confirmed visually by the command field caret; structured focus reported the WebView root, so exact text readback was required afterward.

Fresh focused verification: **28/28 tests, two files, exit 0**, single worker/sequential files:

```powershell
node node_modules/vitest/vitest.mjs run src/components/mini-cad/__tests__/selectionSnap.test.tsx src/components/mini-cad/__tests__/workspace.test.tsx --maxWorkers=1 --no-file-parallelism --reporter=verbose
```

`focused-tests.log` and `focused-tests.exit.txt` retain the result. `audit-followup.py` verifies native postconditions, exact prior identity/geometry, restored draft, all **547 unchanged source/config/spec/fixture pins**, unchanged matrix and no selected publication output. Source and disposable file SHA-256 remain `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e`. Historical full-suite/build/backend/native diagnostics remain retained, not rerun on unchanged source.

Remaining: Shift-held/hover/live-overlay/mid-drag/pan/DPI native branches lack the supported input path; native async fault/revision injection remains NOT_RUN. Selected publication remains blocked by the recorded license-network failure; no retry under unchanged conditions. Save, actual licensed DB readback/restart, independent DWG corpus/AUDIT, signing and clean-machine release evidence remain open. Neither audit PASS nor these bounded observations promotes a complete MVP row or full contract. No installs, Save/export, source overwrite, cleanup, deletion, staging, commit or agents.
