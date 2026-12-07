# Native layer eligibility and selection pruning — 2026-11-22

Bounded manual acceptance of existing MiniCAD layer behavior on official Sky target HWND329284. No product, test, config, build or deployment changes. [Plan](../../plan-mini-cad-layer-eligibility.md). Evidence: `debug_output/cad-mvp/layer-eligibility-20261122/`.

## Accepted branches

| Branch | Observations and outcome |
| --- | --- |
| Off prunes selection | 12–17: select LINE on layer0, Off hides LINE and changes selection1→0 while retaining4 entities. Undo restores visibility/selection and clean state; Redo repeats pruning. Make-current Off layer refuses, current remains CUT. |
| Independent flags | 18–26: Freeze while Off, thaw while Off leaves LINE hidden. ALL selects only3 CUT entities. Freeze again, On while frozen leaves LINE hidden and retains3 selected; thaw reveals LINE without adding it to selection. Frozen layer cannot become current. |
| Flag history | 27–32: six Undo steps restore the six committed flag transactions to layer0 On/thawed/unlocked,1 LINE selected, clean with Undo disabled/Redo enabled. Refusals add no transaction. |
| Current-layer guards | 33–35: Off, Freeze and Lock current CUT each refuse with “Chuyển current layer trước khi tắt/freeze/lock.” State stays clean, currentCUT and selection/history retained. |
| Freeze pruning | 36–37: Freeze layer0 while On and selected hides LINE/prunes1→0; Undo restores visibility/selection and clean state. |
| Lock inspection | 38–44: Lock layer0 leaves LINE visible/selected; make-current locked layer refuses. Escape then clicking locked LINE selects it for inspection. Adding editable CIRCLE produces mixed2-object selection. |
| Atomic Properties refusal | 48–53: stage explicit white `#ffffff` for both selected entities, Apply refuses whole batch: “Toàn bộ lựa chọn phải hỗ trợ style, hiển thị và không khóa/xref; không sửa một phần.” Cancel clears draft. |
| Atomic Move refusal | 54–66: Move refuses mixed locked/editable selection with “Không thay đổi đối tượng nào.” LINE remains `(10,20)→(50,20)`, layer0, raw `#a4e7c2`, ByLayer linetype/lineweight. CIRCLE remains center`(95,35)`, R12, CUT, raw ByLayer, effective`#ff0000`, ByLayer linetype/lineweight. |
| Restoration | 68–71: one effective Undo removes only Lock, returns copy clean/Undo disabled/Redo enabled; manager shows both layers On/thawed/unlocked. Close clean disposable tab without a discard/save prompt. |
| Original history | 72–78: original seeded colorRedo changes LINE to raw`#0000ff`; Undo returns raw`#a4e7c2` with original geometry/style. Final4 clean entities/0 selected/currentCUT/504%/Select/empty command, Advanced and manager closed, Undo disabled/Redo enabled. |

The source fixture and byte-identical disposable fixture SHA256 are `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e`. No disk Save/export occurred. Other native sessions4195862/525134 received no input.

## Evidence and harness limitations

78 observations,67 input attempts,63 returned inputs,4 input errors,147 images. `actions.json` is authoritative: the File-name indexed set at observation6 is recorded as an error, superseding the earlier handoff's description of a nonthrowing returned diagnostic. The other errors are unknown screenshotID during recovery, a non-target Code window and a user-input diagnostic. All are retained with immediate refresh; no error is counted as successful acceptance input.

Indexed combo clicks45/47 and Undo click67 returned without the intended change. Visible-coordinate clicks48/68 produced the observed result. An idle kernel reset did not execute the pending click. Recovery observed a minimized/compact window and restored the maximized1080×1880 view; fresh state was read after diagnostic/occlusion before proceeding. These are harness limitations, not demonstrated product defects. AX often trails the screenshot by one observation; report rows reference the screenshot outcome and subsequent ready AX, rather than assuming returned input means success.

`audit.cjs` verifies all source/prior/served pins, original/copy fixture, screenshot hashes, observation/action pairing, target, preceding AX/screenshot references and key acceptance text. The inherited preservation verifier runs in memory with only its outputs redirected into this slice. It preserves native29/protected551/R42 clean, HEAD/index, previous evidence and live HTTP assets. Fresh verification checks373 source pins,715 prior evidence pins and46 served pins. See `verification-pre-docs.json`, final `verification.json`, `audit-docs-final.log` and explicit `audit-docs-final-exit.txt` receipt.

## Remaining scope

This accepts the listed branches only. Broader flag/type/xref permutations, every locked transform family and Ctrl+Z/Redo with text/select controls focused remain unaccepted. Held Shift, hover/live overlays, mid-drag Cancel, viewport pan/DPI and controlled native asynchronous Open/export fault interleavings remain open. Native DWG corpus/private-context/regeneration/admission/loaded-graph/Save, actual license/DB, selected publication, production/signing/engines/install/clean-machine gates remain open. User has no external AutoCAD/BricsCAD; local Rust exists.

Matrix remains **20 PASS / 10 NOT_RUN**; all46 full contracts remain **NOT_RUN**; master plan incomplete. Historical515 MiniCAD tests/typecheck/build and47 async tests are historical, not fresh runs in this slice. Next local task: keyboard-focus Undo/Redo and remaining selection/snap/cancel branches.
