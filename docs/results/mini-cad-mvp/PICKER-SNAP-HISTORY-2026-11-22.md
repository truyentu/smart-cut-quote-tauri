# Native picker recovery, Center snap and keyboard history — 2026-11-22

Bounded native verification using official `@oai/sky`, target HWND 329284. Other SmartCut windows 4195862 and 525134 received no input. No product source/config/spec/fixture changes; matrix remains **20 PASS / 10 NOT_RUN**, all **46 full contracts NOT_RUN**, master incomplete.

## Picker recovery and actual publication result

Fresh inventory selected the existing target. Initial screenshot was 357×932 with stale maximized accessibility geometry. A coordinate click on the visible maximize control produced a fresh 1080×1880 frame.

The Export picker opened. Accessibility incorrectly reported Search Box focus while screenshots showed File name selected. Alt+N did not resolve that discrepancy. A coordinate click in File name followed by Ctrl+A visibly selected its current value; literal text entry then produced the exact new destination in both File name accessibility values and the screenshot. No `set_value` retry or custom input helper was used.

The new destination was checked absent before Save:

`debug_output/cad-mvp/dxf-picker-recovery-1795365243659/native-selected-output.dxf`

Save was clicked once. The settled native UI returned:

```text
License bị khóa: network error: error sending request for url (http://127.0.0.1:8787/verify)
```

No selected output exists. The original drawing retained 4 entities, 0 selected, CUT, Select, empty command, Advanced closed, Undo disabled and Redo enabled. Picker path entry/submission is now observed; successful publication/readback remains **BLOCKED by license network**, not blocked by filename entry. No license/security/config change was made.

## Center override with committed geometry

A byte-identical copy `snap-history-copy.dxf` was opened in a separate tab. Its initial history was empty. The source Circle has WCS XY center `(95,35) mm`, radius 12 mm. With LINE active, the next-point override was set to Center. Clicking near the circle center (raw pointer footer approximately `95.589,35.287`) advanced the prompt and reset the override to `Next point…`.

A second click committed one LINE; Escape ended the pending chain while retaining the segment. Selection and Advanced Geometry read back:

- UUID: `d9141557-3464-4b00-9a0b-cb674e166269`
- Start: `95,35`
- End: `75.13475177304964,54.74822695035459`
- Layer CUT, ByLayer color/linetype/lineweight; effective color `#ff0000`.

This verifies the acquired Center point in committed geometry, beyond the earlier prompt-only observation. It is UI geometry readback; output-file roundtrip remains blocked. Back/cancel permutations, hover and held-input branches remain unaccepted.

## Empty-command keyboard history

After closing Advanced Properties, a coordinate click visibly focused the empty CAD command field. Ctrl+Z removed the committed segment: 5→4 entities, clean tab, Undo disabled/Redo enabled. Ctrl+Shift+Z restored 4→5 entities. Selecting the restored LINE and reopening Advanced Geometry confirmed the same UUID and exact Start/End values above. A final toolbar Undo restored the disposable tab to 4 entities, 0 selected and a clean title.

This accepts the bounded empty-command Ctrl+Z/Ctrl+Shift+Z path with an actual committed transaction. It does not cover every input focus or nonempty text branch.

## User-input boundary and preservation

The attempted clean-tab close was rejected by the runtime with:

```text
user input was detected in this window; call get_window_state before continuing
```

A fresh observation without replay showed the copy still open with 4 entities and Circle active at its first-point prompt. No further app input was sent, so the user's active tool was not canceled. The copy is left open; do not claim it was closed or that the final active tab is the source. Original-tab history was not edited by the copy workflow. Source and disk copy remain byte-identical at SHA-256 `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e`.

Evidence: `debug_output/cad-mvp/dxf-picker-recovery-1795365243659/` stores inventory and 40 native states, including exact destination, license response, committed/Redo geometry and final user-input boundary. `audit-recovery.py` verifies these assertions, source/copy hashes, all 547 baseline pins and unchanged acceptance counts. Earlier test/build evidence is retained; no heavy suite was repeated on unchanged source.

Next: resume remaining native input/cancel branches when the window is available. Successful publication/Save and actual licensed database flow require the legitimate configured license service. Independent DWG corpus/AUDIT, production/signing and clean-machine gates remain open as recorded in the master ledger.
