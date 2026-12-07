# MiniCAD native input — supervised manual protocol

Status: **Bounded supervised Shift removal/repeat, endpoint/midpoint hover/leave/Cancel, middle-pan and post-pan LINE selection PASS; broader native acceptance incomplete**. The official cua_repl inventory and fresh AX/screenshot confirmed Save v2 window132220. The current Windows wrapper explicitly rejects click.key/click.durationMs and pressKey.durationMs. It exposes no pointer move or middle-button drag. Earlier sky window2 limits therefore still apply; do not emulate these gestures using a different click or left drag. Historical pending notes below are superseded only for the later observed slices.

## Supervised observation — middle-pan and post-pan geometry, 2026-11-23

Operator confirmed an external mouse with a pressable wheel. Assistant clicked Zoom to fit and captured baseline506%, clean7 entities/0 selected, Select, CUT_QA_STYLE, Undo disabled/Redo enabled. First timed capture stayed at baseline and did not establish input. Operator then explicitly reported middle-drag moved the drawing. Fresh native AX/screenshot showed all geometry translated approximately28 px right/7 px down: LINE screen endpoints moved from about91,731/294,731 to119,738/322,738. Zoom stayed506%; no menu; clean7 entities/0 selected and idle history unchanged. Input provenance is operator-reported physical middle input, not agent-injected drag.

Assistant normal-clicked shifted LINE at210,738. Native Properties read Start10,20/End50,20 with clean7 entities/1 selected,506%, Undo disabled/Redo enabled. Scene stayed at the panned position through the ordinary click after reported release; this bounds release/post-pan hit-testing evidence, not a continuous motion trace or full release/leave contract. Assistant Escape then Zoom to fit restored original framing, clean7 entities/0 selected, Select/506%, CUT_QA_STYLE and idle history. Separate dirty source and clean styled-export tabs preserved. No Save/export, geometry commit, restart, product/config/license edits or cleanup.

SHA256 recheck matched prior pins:

| File | SHA256 |
| --- | --- |
| save-lock-20261123T052814/save-lock-managed.dxf | F116849A112BAC06E62D36D006D076DE0B2CDADD414839A6DD010F9527DE68C9 |
| native-tail-20261123-045809/native-tail-input.dxf | ACBE64A9A084EC303140461EFEA3425A0DE8A72E0BF1DEDDBBD89DAFBE3D633D |
| native-tail-20261123-045809/native-tail-style-export.dxf | 2427502867331541F4EF8D2085AE4DAB1AF4181A9506BB9D4BB72F0AF41CD994 |

Bounded middle-pan/fixed zoom and post-pan LINE selection/WCS PASS. Actual DPI, center/post-pan hover, exact camera internals, full held-selection/release/leave contracts and opaque full-model identity remain unverified. Screenshot/AX evidence is in the official tool transcript; no standalone images saved. No automated suite rerun for evidence-only acceptance.

## Supervised observation — Shift removes selected LINE

The operator agreed to native manual testing. An initial capture after exploratory operator clicks showed0 selected; that ambiguous sequence was not counted as acceptance. The assistant then normal-clicked the lower-left LINE using a fresh screenshot:1 selected, LINE Start10,20/End50,20,7 entities, clean QA tab, Undo disabled/Redo enabled. The operator was explicitly instructed to hold Shift and click that same selected LINE, then replied `xong`. Fresh AX and screenshot showed0 selected,7 entities, clean QA tab, same current CUT_QA_STYLE, Select/506%, Undo disabled/Redo enabled; the LINE lost its blue selection highlight. This bounded manual-assisted removal case PASS uses operator-reported held input and independently observed native postconditions. It is not agent-injected held input or full Shift contract acceptance. Repeated Shift on the unselected LINE, hover and middle-pan remain pending.

The operator then repeated the instructed Shift-click on the unselected LINE and replied `xong`. Fresh AX/screenshot verified0 selected stayed0,7 entities, clean QA/current CUT_QA_STYLE, Select/506%, Undo disabled/Redo enabled. Repeated removal-only case PASS (manual-assisted). The assistant activated LINE and observed the first-point prompt with7 entities/0 selected and clean tab. A20-second operator hover window did not capture acquisition: the screenshot pointer remained on the toolbar and no snap overlay appeared. This is incomplete input observation, not a snap failure. LINE is still active awaiting its first point; next handoff asks the operator to send `bắt đầu hover`, then move to the lower-left LINE endpoint without clicking while the assistant waits and captures. Hover and middle-pan remain unverified.

## Supervised observation — endpoint/midpoint hover and leave

The operator sent `bắt đầu hover`; after a20-second operator-action interval the native screenshot showed the endpoint marker at the lower-left LINE start and label `endpoint · 10.000, 20.000`. LINE remained at its first-point prompt,7 entities/0 selected, clean QA tab. The assistant requested movement to the midpoint without clicking; the next capture after20 seconds showed midpoint marker and label `midpoint · 30.000, 20.000`, still first-point prompt/clean7 entities. A requested pointer leave to the toolbar produced no snap marker or label. Assistant Escape returned Select with7 entities/0 selected, clean QA, Undo disabled/Redo enabled. Bounded endpoint/midpoint live-hover, leave cleanup and no-commit Cancel PASS (manual-assisted).

The structured AX tree did not expose the snap overlay and retained an older coordinate footer while the screenshot clearly showed the live label and10,20 or30,20 footer. Snap results therefore use screenshot readback, not stale AX coordinates. Center hover, actual DPI changes, full opaque snapshot identity and full selection contracts are not promoted.

A subsequent20-second middle-pan request did not capture a performed gesture: screenshot scene remained at baseline, pointer stayed on the toolbar,7 entities/0 selected and clean idle history remained. This is pending operator input, not a demonstrated pan failure. Next handoff: operator sends `bắt đầu pan`, then presses/holds middle mouse in empty canvas, drags a short distance and releases before capture. Current app is safely idle Select/506%/clean7 entities/0 selected.

## Pan attempt after explicit operator readiness — ambiguous input

Operator sent `bắt đầu pan`. After20 seconds, native screenshot showed the WebView canvas context menu (`Save image as…`, `Copy image`, `Inspect`) and zoom501% rather than baseline506%. Count7/selection0 and clean QA retained. Assistant sent Escape to dismiss the menu. The next snapshot showed no menu, Select, count7/selection0, clean QA, Undo disabled/Redo enabled, but zoom had changed further to552% and the scene differed. Thus pure middle-pan with fixed zoom was not isolated; do not call this PASS or a product pan failure. Assistant requested that the operator stop input and identify mouse versus touchpad/middle-button capability. Awaiting hardware clarification; latest observed view552%, original source/QA tabs retained. No Save/export or document edit.

## Preserved baseline

Active save-lock-managed.dxf: AC1021/mm, clean7 entities/2 selected, current CUT_QA_STYLE, Select, zoom506%, Undo disabled/Redo enabled. Selected LINE on layer0 and Circle120,80/R5. Other tabs remain dirty native-tail-input.dxf and clean native-tail-style-export.dxf. No native input was sent during the capability recheck. Baseline screenshot1073x932 is visible in the tool transcript.

The operator performs the unsupported gesture; the assistant observes AX/screenshot before and after. Record the gesture as operator-reported input, not agent-injected input. If the operator is unavailable, leave the cases NOT_RUN. Do not repeat the automated suite solely for this unchanged capability limitation.

## Sequence

1. **Shift removal:** while Select is active, hold Shift and click the selected horizontal LINE near the lower-left canvas. Stop for capture: selection2 ->1, LINE unselected, Circle retained. Repeat Shift-click the same LINE; selection must remain1 (removal-only contract). Stop for capture. Release Shift and click LINE normally; selection returns2. Geometry7, clean marker and idle history controls must remain unchanged at each step.
2. **Middle pan:** with Select idle, hold middle mouse and move a short distance in an empty canvas area, then release. Stop for capture. Scene moves, zoom stays506%, geometry7/selection2 and clean/history state retained. Move normally without holding middle; scene must not continue panning. Stop for capture. Exact camera values are not exposed by AX; do not claim them from a screenshot.
3. **Hover after pan:** assistant starts LINE without accepting a point. Operator moves pointer near a LINE endpoint and leaves it there without clicking. Capture live endpoint label and exact WCS candidate. Move near midpoint and capture. Move out of canvas and capture disappearance. Assistant cancels LINE with Escape; no new entity, dirty marker or history entry. Use Zoom to fit to restore view if needed; verify stable geometry/history and source bytes.

For each case log input provenance, native before/after observation, selection and entity count, dirty/history state, WCS readback where exposed, and result. A test passes only after these observations; operator availability or a plan alone is insufficient.
