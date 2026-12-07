# MiniCAD keyboard focus, selection and cancel — 2026-11-22

Bounded native acceptance of existing MiniCAD behavior on official Sky target HWND `329284`. No product, test, config, build or deployment changes were made. [Plan](../../plan-mini-cad-keyboard-focus.md). Evidence: `debug_output/cad-mvp/keyboard-focus-20261122/`.

## Accepted branches

| Branch | Evidence and outcome |
| --- | --- |
| Disposable copy and history seed | Observations 5–27 opened the byte-identical `keyboard-focus.dxf` copy, confirmed 4 entities, selected LINE, and committed one reversible color/style transaction. The copy remained disposable; no disk Save/export occurred. |
| Undo/Redo with command input focus | Observations 28–35 focused the CAD command field, entered a nonempty `TEST` draft, then sent `Ctrl+Z` and `Ctrl+Y`. The command draft stayed visible while CAD history controls changed; the style/history state was inspected after each refresh. `Ctrl+Shift+Z` and a separate committed transaction created while command focus remained are NOT_RUN. |
| Undo/Redo with Properties focus | Observations 54–60 focused the selected LINE Properties color combo and sent `Ctrl+Z`/`Ctrl+Y` with no Properties draft. Geometry and style stayed unchanged and no new transaction was created. Advanced Properties exposed no editable geometry text field. |
| Selection and command focus | Observations 37–45 selected LINE/CIRCLE, cleared selection with a blank canvas click, selected all 4 entities with canvas `Ctrl+A`, and showed mixed Properties for the multi-selection. `Ctrl+A` with the command field focused selected command text only and did not alter entity selection (observations 64–68). Shift add/toggle/remove and exact entity IDs are NOT_RUN. |
| Invalid command and Escape | Observations 46–53 kept `BOGUS` as input and refused it without geometry/history mutation. Escape cleared a nonempty command draft and returned to the normal prompt. |
| Advanced/OSNAP branches | Advanced Properties and Object snap settings were opened (observations 59–63), but the available UI did not expose an editable geometry field or a stable one-point Center override in this slice. Center override consumption/reset, invalid typed snap input, local snap Undo and tool-change clearing are NOT_RUN. |
| Restoration | Observations 69–71 closed the disposable copy and returned to the source. Final source is 4 entities, 0 selected, current layer `CUT`, zoom `504%`, tool `Select`, empty command input, Advanced closed, Undo disabled and Redo enabled. Other native sessions `4195862` and `525134` received no input. |

The source fixture and byte-identical disposable fixture SHA256 are `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e`. The three retained input errors are the titlebar user-input diagnostic and two stale Chrome Legacy Window popup targets; each was recovered with a fresh observation and is preserved in `actions.json`.

## Evidence and harness limits

There are 71 observations, 54 actions, 51 returned inputs, 3 retained input errors, 112 screenshots and 59 distinct screenshot contents. `audit.cjs` verifies source/served/prior pins, fixture hash, target identity, action-to-observation linkage, preceding AX/screenshot references, screenshot hashes, the retained error allow-list and the final source state. It also runs the inherited preservation verifier in memory with outputs redirected into this slice.

This slice does not certify hover, held-input, live overlay, mid-drag cancel, DPI/viewport behavior, controlled native asynchronous Open/export races, native DWG/Save, license/database, production/install or clean-machine gates. Matrix totals remain **20 PASS / 10 NOT_RUN**; all **46** full contracts remain NOT_RUN and the master plan remains incomplete. Historical test/build results are not fresh runs in this UI-only slice.
