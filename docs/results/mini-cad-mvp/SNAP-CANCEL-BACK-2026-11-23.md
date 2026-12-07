# Native Snap / Cancel / Back follow-up — 2026-11-23

Bounded native observations on the separate `snap-history-copy.dxf` tab, HWND 329284, using the official Computer Use runtime. No product changes. Master incomplete; original matrix stays 20 PASS / 10 NOT_RUN and all 46 full contracts NOT_RUN.

## Observed branches

| Branch | Observed postcondition | Evidence state |
| --- | --- | --- |
| Circle 2P Back with an accepted first point and Center armed | Step 2 → Step 1; accepted point removed; override reset to Next point; 4 entities, clean | `c2p-first-point`, `c2p-center-armed`, `c2p-back-armed` |
| Back with typed candidate `50,90` | First Back removes candidate/geometry preview and disables Accept; retains Step 2 and accepted first point `31.843972,109.755319` | `candidate-text-settled`, `candidate-back-once` |
| Second Back | Removes accepted first point; returns Step 1; no geometry committed | `candidate-back-twice` |
| Cancel curve | Returns Select; 4 entities / 0 selected; clean; Undo disabled / Redo enabled | `curve-cancel` |
| LINE Center, click blank canvas far from available centers | Native hint says no candidate within 8 px; first-point prompt and Center override retained; free point rejected | `line-center-no-candidate` |
| Escape with LINE/Center armed | Returns Select, clears override, retains 4 clean entities and Redo availability | `line-escape-armed` |
| Draft preservation | Original Circle Center/R first-point prompt and exact unsubmitted draft restored in 357×932 window | `initial-state`, `restored-draft-final` |

Exact draft restored: `Inline Execution — thực hiện tuần tự trong session này.` The source tab and disposable tab remain open. No pending-point click or Enter was sent after restoration. Cursor readout differs because of test pointer movement; no claim of restoring cursor position. Redo button availability was observed; the exact earlier transaction was not replayed in this follow-up.

Typing in Curve point immediately produced a candidate preview in this build; a separate Preview click was unnecessary. This observation supersedes the earlier assumption that typing alone could not enable Accept. Accessibility focus continued to report RootWebArea; screenshot focus/caret and settled field values were used. Immediate frames sometimes preceded the update, so a read-only settled capture was taken without replaying input.

## Verification

Fresh focused regressions: **59/59 PASS**, 3 files, exit 0, single worker / sequential files. Command from `smart-cut-quote/`:

```powershell
& '../..\.tools\node-v24.22.3-win-x64\node.exe' node_modules/vitest/vitest.mjs run src/components/mini-cad/__tests__/selectionSnap.test.tsx src/components/mini-cad/__tests__/precisionModes.test.tsx src/components/mini-cad/__tests__/precisionInput.test.tsx --maxWorkers=1 --no-file-parallelism --reporter=verbose
```

Evidence: `debug_output/cad-mvp/snap-cancel-followup-1795366683306/`, including `focused-tests.log`, native JSON states and `audit-followup.py`. Run the audit from the project root:

```powershell
python debug_output/cad-mvp/snap-cancel-followup-1795366683306/audit-followup.py
```

Audit checks native assertions, exact draft restoration, unchanged source/copy SHA-256, all 547 baseline pins and unchanged acceptance counts. Source/copy SHA-256: `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e`. Earlier full 515-test/typecheck/build/backend/native diagnostics are retained; unchanged full suites were not rerun.

## Open boundaries

This is supplemental evidence for Task 2 and Curve Back behavior, not full `MVP-SNAP-01` / `MVP-CANCEL-01` acceptance. Shift-held selection, hover-only acquisition, mid-drag Escape, DPI variants and native asynchronous fault injection remain NOT_RUN. Licensed DXF publication/Save/actual DB, independent DWG corpus/AUDIT and production/signing/clean-machine gates remain open. Known license-network refusal was not retried; Save capability remains unchanged. No installation, staging, commit, cleanup, deletion or delegation.
