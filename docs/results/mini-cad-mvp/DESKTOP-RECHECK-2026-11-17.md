# Mini CAD — Computer Use recheck and plan audit

Date: 2026-11-17. Target: the new `/cad` workspace, not legacy DXF Healing. [Active plan](../../plan-mini-cad-workspace-first.md) · [MVP matrix](../../mini-cad-mvp-acceptance-matrix.json). Evidence: `debug_output/cad-mvp/desktop-audit-20261117/`.

## Direct interaction result

**BLOCKED before window inventory. No new live screenshot or input action was obtained.** Both the existing `node_repl`/`@oai/sky` initialization and the current `cua.getState()` entry point returned:

```text
failed to write kernel assets: The system cannot find the path specified. (os error 3)
```

One official JavaScript kernel reset succeeded. The subsequent fresh initialization returned the same error. This is earlier than the previously recorded native screenshot timeout: the runtime cannot initialize sufficiently to select a current target. The exact missing path and provider root cause are unknown; app source changes cannot be justified from this error alone.

The existing SmartCut GDI adapter is capture-only and requires a fresh official selection (maximum age 120 seconds), then independently checks executable, unique visible window, foreground, bounds/DPI, occlusion and hit targets. No fresh selection exists, so no new capture was attempted. Its allowlist/freshness checks were not weakened. A process ID, historical screenshot or old selection is insufficient. No unsupported input transport, fabricated native window or screenshot ID was used.

Read-only process inspection finds the task-local server PID14360 and Edge app PID15960 with `/cad` and the isolated project profile, plus SmartCut PIDs6308/12480. This proves process presence, not visibility, focus, current document or the route inside either Tauri window. No process was launched, refreshed, closed or killed. `/cad` returns HTTP200; the current HTML and referenced JavaScript/CSS are checked against the retained compiled artifact in `verification.json`.

## What has code/test evidence

Fresh focused run: **13/13 PASS**, comprising 9 session and 4 mounted workspace tests. Exact command, exit0 and log are retained. Mounted tests mock the native canvas boundary; they exercise the real command form, session, store and history. This is not desktop input acceptance.

| Plan area | Current `/cad` implementation | Evidence boundary / remaining work |
| --- | --- | --- |
| Workspace / New | Dedicated dark CAD shell; empty mm scratch; New cancel/discard dialog | Mounted tests pass. One active document only; no multi-session tabs. Desktop rendering/input unverified this run. |
| Point input / Draw | Absolute, relative and polar coordinates; repeated LINE, local Undo; center-radius/point CIRCLE | Session tests pass for basic geometry, validation and history. Complete preview/input branches unaccepted. |
| Modify / history | Selected LINE/CIRCLE Move, repeated Copy, Delete; atomic locked/stale rejection; Undo/Redo | Session tests pass for basic paths, identities, geometry and rejection. No native loaded-document transaction. |
| Lifecycle | Inspector toggle/resize preserve store/history; Escape cancels active command | Mounted tests pass at the mocked canvas boundary. Idle Escape and dirty identity have source discrepancies below. |
| Selection | Click, Shift toggle, ALL, box selection wired | Pointer path is not exercised by the mounted tests. Add/remove semantics and crossing need correction. |
| Snap / view | Endpoint/Midpoint/Center, OSNAP toggle, grid display, middle-button pan, wheel zoom, fit wired | No fresh direct-input evidence. Running-type configuration/one-shot override absent. |
| Properties / Layers | Read-only selected geometry and General fields; one actual layer0 | Layer manager, state/style/current changes, editable properties and inheritance workflows absent. |
| File / session | New scratch only | Open, raw inventory/qualification, export-copy and verified reopen absent; file buttons disabled. No persistence acceptance. |
| Remaining approved Draw/Modify | Some controls visibly disabled | PLINE, RECTANG, ARC variants, Trim/Extend/Offset and Rotate/Mirror/Scale not connected in this workspace. Other legacy implementations do not count. |
| Native DWG | Isolated R42 harness; no `/cad` native bridge | Loaded transactions and production Save remain BLOCKED. No native file edited in this audit. |

Prior 20 focused/6 UI regression results, TypeScript/build and inspected browser renders remain historical supplemental evidence in [the implementation report](WORKSPACE-2026-11-17.md); they were not rerun or relabelled as real interaction here.

## Source discrepancies against approved contracts

These are **source findings**, not claimed reproductions by live Computer Use. The 13 existing tests do not cover these complete branches.

1. **CAD-SELECTION-001 — additive selection/removal.** Approved [F-SELECT](../../approved/CAD-SELECTION-SNAP-UNDO/B01/SPEC.md) says normal click adds and Shift removes. `MiniCadCanvas.tsx:44-46` initializes an empty set for a normal click, replacing previous selection; Shift toggles, including adding an unselected object. Box Shift also adds (`:64`). Reproduce after input recovery: select A, normal-click B, then Shift-click an unselected C; expected `{A,B}` then unchanged, current source produces `{B}` then `{B,C}`.
2. **CAD-CANCEL-001 — idle/box Escape.** F-CANCEL requires transient box cancellation first and idle Escape clearing selection. `MiniCad.tsx:45` calls `session.cancel()`; `session.ts:70-72` does not clear selected IDs. Canvas box reset only depends on tool changes (`MiniCadCanvas.tsx:30`), so cancel while already in Select supplies no explicit box reset. Reproduce: select A, press Escape; then start an empty-area drag and Escape before release. Inspect selection/box and history separately.
3. **CAD-CROSSING-001 — exact crossing geometry.** F-SELECT requires entity inclusion or intersection with the crossing region. `MiniCadCanvas.tsx:62` uses bounding-box overlap for crossing. A LINE `(0,0)→(100,100)` and crossing region `x=0..10,y=90..100` overlap in bounding boxes although the stroke misses the region. A circle region wholly inside its perimeter is another false positive. Window containment and crossing intersection need separate entity-aware predicates.
4. **CAD-SNAP-001 — missing running configuration / one-shot override.** F-SNAP and MVP-SNAP-02 require running-set changes and a one-point override that resets after acceptance/cancel. Canvas fixes the enabled types to Endpoint/Midpoint/Center (`:31,:40`); workspace exposes only OSNAP on/off. No override lifecycle is wired.
5. **CAD-HISTORY-001 — dirty state identity.** F-UNDO/F-REDO and MVP-HISTORY-04 require saved-state identity, including branches. `MiniCad.tsx:23` uses `entities.size > 0`. Drawing a line and then deleting it reports clean at a new history state, unlike the approved identity contract. There is no saved marker or file workflow yet. This must be resolved before dirty-close/export acceptance; entity count cannot become its persistence criterion.

The complete LINE candidate-first Undo/preview contract also needs a dedicated review: canvas hover candidates are outside the session, while session local Undo immediately reverts a chain segment. The passing local-Undo test does not cover a hovered pending candidate. No additional failure claim is made without that focused case.

## Acceptance and next order

MVP-RUN-01 remains BLOCKED. The other29 live MVP cases and all46 complete approved function contracts remain NOT_RUN. Source mismatches are linked in supplemental coverage rather than being relabelled as observed live FAILs. Phase remains M1_SCRATCH_PARTIAL.

Next: recover a working official inventory/input runtime; select the actual `/cad` target; obtain a fresh inspected native/GDI frame; operate one action at a time and verify geometry/history after each. Run selection/cancel/crossing/snap/dirty cases above as well as LINE/CIRCLE → Move/Copy/Delete → Undo/Redo. Correct the identified M1 gaps in focused slices, then implement bounded DXF inventory/Open → create-only Export DXF copy → real reopen (M2). Advanced workflows and native loaded Save retain their separate gates.

No product/native code, dependency, Computer Use configuration, approval package or Git index changed in this recheck. Documentation/evidence only; no agents or commits.

Integrity checks are retained in `verification.json` and `verification-final.json`. The initial checker decoded the preserved PowerShell UTF16LE test log as UTF8 and failed only its log-text match, despite exit0. The final supplement reads the original bytes with their actual encoding and repeats the source/artifact/approval/index/native/status/HTTP checks. The original log and failed checker result are retained; no test or product change was made for this correction.
