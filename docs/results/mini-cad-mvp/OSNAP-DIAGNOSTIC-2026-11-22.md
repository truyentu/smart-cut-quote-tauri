# Object Snap native diagnostic — 2026-11-22

Target: official Sky HWND `329284`, source tab `four-types.dxf`, no file Save/export and no product changes.

## Observed

1. Reinitialized Computer Use after kernel reset and selected the returned window by inventory.
2. Target initially restored compact at `357×932`. AX click on `Object snap settings` returned `coordinate input geometry is unavailable`.
3. AX maximize (`Restore`/`Maximize` title-bar control) succeeded; target became `1080×1880`.
4. With a fresh accessibility tree, AX click on `Object snap settings` returned without error but no dialog, checkbox list, or modal appeared.
5. Fresh coordinate click at the footer gear also returned without error but no dialog appeared.
6. Source restored with `4 entities / 0 selected / CUT / 504% / Select / empty command / Advanced closed / Undo disabled / Redo enabled`.

## Interpretation

The compact failure is a Computer Use coordinate-geometry limitation. The post-maximize no-dialog result is inconclusive between runtime build/wiring and input hit-test; automated `selectionSnap.test.tsx` already passes the dialog behavior. Therefore Center override and Shift held-input remain **NOT_RUN**; no product fix is justified from this evidence.
