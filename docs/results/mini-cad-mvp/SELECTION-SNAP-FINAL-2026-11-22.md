# Native Selection/Snap final-finish slice — 2026-11-22

Official `@oai/sky` selected the returned native window HWND 329284. Other MiniCAD windows 4195862 and 525134 received no input. This is bounded evidence, not full frozen-contract acceptance.

## Fresh observations

1. Initial screenshot was compact 357×932 although accessibility contained maximized-window geometry. AX title-bar Restore click failed with `point (1002, -37) is outside window bounds ... width: 357, height: 932`. No product correction was inferred from this tool error.
2. After fresh inventory, activation and screenshot, coordinate click on the visible maximize button restored a 1080×1880 screenshot.
3. AX click on Object snap settings returned but did not open a dialog. Coordinate click on the gear in a fresh screenshot **opened the real Object snap dialog**. Endpoint/Midpoint checked and Center unchecked were visible. Cancel closed the dialog. This resolves the earlier no-dialog uncertainty for the tested coordinate path; no runtime wiring fix was needed.
4. LINE was started without committing geometry. The real next-point combo offered Endpoint/Midpoint/Center. End + Return selected Center; the combo displayed `Center`.
5. A click near the visible CIRCLE center advanced LINE from first-point prompt to next-point prompt and reset the combo to `Next point…`. This observes one-shot override consumption. It does **not** independently certify the exact acquired WCS coordinate because no committed entity was created/read back.
6. Escape returned to Select with 4 entities, 0 selected, CUT, empty command, Advanced Properties closed, Undo disabled, Redo enabled. No history transaction, source Save or output publication occurred.

## Still missing

- Shift add/toggle/remove: official API has keyboard chords but no hold-key-across-click parameter.
- Hover-only/live-overlay and mid-drag Escape: official API exposes atomic drag, not a controllable held-button/move/cancel sequence.
- Pan/DPI/very-narrow complete contracts remain NOT_RUN.
- Center exact acquired geometry and reset on each Back/cancel permutation remain outside this bounded observation.

## Native destination attempt

Export picker opened. `set_value` for the freshly observed File name index failed with `element 351 is not available in cached app state`. Subsequent focus reported Search Box while screenshot showed a partial File name value; coordinate focus was not reliably confirmed. Escape canceled the picker before Save. Final screenshot confirms no modal and the original 4/0/CUT/504%/Select/Undo-disabled/Redo-enabled state. Successful selected publication was not attempted; prior license-service failures remain historical blockers, not a fresh license response from this run.

Evidence: `debug_output/cad-mvp/final-finish-20261122/native-*.json`, containing accessibility, actual screenshot data and screenshot metadata. Source hashes are checked against `baseline-hashes.json` in the final audit. No product changes were justified by these observations; original matrix remains 20 PASS / 10 NOT_RUN and all 46 full contracts remain NOT_RUN.

## Later inline follow-up

[Picker/Snap/history report](PICKER-SNAP-HISTORY-2026-11-22.md) adds committed Center readback on a byte-identical separate tab: Start `95,35` mm; Ctrl+Z and Ctrl+Shift+Z with empty CAD command focus retained UUID and exact geometry. This resolves the exact-coordinate gap for that bounded Center acquisition. Back/cancel permutations, held-input/hover/DPI gaps remain open. Native publication now reaches a fresh license-network refusal after verified filename entry. The disposable tab was restored clean, then user input changed its active tool to Circle; no close replay or further input was sent. Matrix/full contracts unchanged.
