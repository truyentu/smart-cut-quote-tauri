# Mini CAD canvas selection focus correction

This is a defect correction within the already approved selection/Delete behavior and completion plan, not a new feature scope. The user authorized sequential implementation and fixes; no repeated design approval or commit is needed.

Native selection-delete observation `keyboard-delete-after-canvas-click` reproduces: input `abc` → Home/Delete produces `bc` without touching the selected LINE+CIRCLE; clear input → click selected LINE → Delete leaves four entities because the input still owns focus. Toolbar Delete removes the same batch. The command handler correctly ignores Delete from inputs. `MiniCadCanvas.down` calls `preventDefault`, the host is not focusable, and no explicit canvas focus occurs. The existing draw-history test replaces the real canvas with a focusable mock, hiding this integration gap.

Choose explicit canvas-host focus when processing selection mouse-down. Add `tabIndex=0` and focus with `preventScroll` immediately before the existing hit/region selection branch. Keep early returns for point prompts, typed candidates, Modify, pan and modal Transform, so command entry and modal guards retain existing ownership. Keep the input Delete guard intact.

Alternatives considered: blurring the input to the document would leave no meaningful keyboard target; allowing Delete from an empty input would weaken the input guard. Neither satisfies focus ownership as directly.

Regression uses the real canvas handlers/session/store with only Konva rendering mocked. It must fail before the correction when focus stays on input, then prove selection click transfers focus, actual focused-target Delete makes one batch, Undo/Redo restore exact Map/IDs, and empty selection retains history. A second guard checks that a point prompt retains command-input focus. No geometry, codec, shared-core, backend or license changes.

Verify focused tests, complete Mini CAD suite, TypeScript and plain Vite build with pinned source; review the two-file diff inline. Publish frontend assets additively with old files/index backup retained. Keep the old app/window and original Redo alive; launch a separate app instance for corrected native acceptance. Native source and EXE stay unchanged.
