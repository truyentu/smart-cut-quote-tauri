# Mini CAD selection and Delete acceptance

Continue the approved completion plan inline, using executing-plans. Evidence-only unless a product defect reproduces. Retain original source tab, Redo and prior evidence. No agents, staging, commit, installation, deletion or license/security changes.

**Goal:** Observe actual window/crossing selection and toolbar/keyboard Delete with input-focus guards on a disposable tab.

**Architecture:** Use the existing verified native app and immutable four-type/two-layer DXF. Real picker/inventory creates a separate tab. At zoom-to-fit, choose an observed rectangle containing the LINE and intersecting only part of the CIRCLE. LTR should select LINE; RTL should select LINE+CIRCLE. Inspect counts/highlights and analytical fixture geometry, retaining opaque UUID limitations.

- [x] Pin prior checkpoint, product/build/EXE/source hashes and exact documentation before-bytes in `debug_output/cad-mvp/selection-delete-20261122/`.
- [x] Open retained four-type source in a disposable tab; zoom to fit. Capture rectangle bounds and map to analytical geometry. Run LTR window and RTL crossing separately, clearing selection between them; inspect selected types/highlights/counts and history state.
- [x] Delete editable selected LINE+CIRCLE via toolbar; Undo once and inspect restoration. Focus actual CAD input and press Delete with observed text/selection; it must edit text only. Then canvas-focus keyboard Delete, Undo and Redo; inspect entity counts and dirty/history states at each stage.
- [x] Undo all disposable mutations, close clean tab and restore original source/current CUT/635%/Redo. No export/database action; retain input bytes.
- [x] Audit hashes, action/image ledgers and historical suffix; update report/master/status/matrix only within actual evidence. Full identity/held-input/46 contracts/native DWG/Save gates remain incomplete where unobservable.

Existing maintained tests are evidence for opaque Map/ID restoration; do not claim UUID inspection from screenshots. No product build/full-suite rerun is needed if source/deployed bytes are identical. A real defect requires failing regression and focused correction before deployment.

## Reproduced canvas-focus defect

[Design/root cause](spec-mini-cad-canvas-selection-focus.md). The native run caught canvas click retaining command-input focus; keyboard Delete then leaves the selected batch untouched. Earlier helper-based focus tests used a focusable canvas mock. Correct this within approved Delete behavior.

- [x] Retain before-bytes of `MiniCadCanvas.tsx` and `__tests__/selectionSnap.test.tsx`; record native failing sequence before any product edit.
- [x] RED: add a regression using real stage handlers and focused-target key delivery. Assert input protection, transfer on selection click, one Delete transaction and exact Undo/Redo restoration; add point-prompt focus guard.
- [x] GREEN: make real canvas host focusable and focus only the selection branch with `preventScroll`; leave input guard and typed point paths intact.
- [x] Run focused regression, full Mini CAD suite, TypeScript/plain build sequentially on consistent pins. Review actual before/after diff inline.
- [x] Additively publish verified frontend assets with index backup; retain old window/session and test corrected build in a separate native instance. Repeat input/canvas Delete, Undo/Redo and point-input focus checks before acceptance.

Result: [report](results/mini-cad-mvp/SELECTION-DELETE-2026-11-22.md). Initial disposable tab closed clean; corrected acceptance used a separate native instance to preserve original session/Redo. That clean corrected source instance is retained for subsequent acceptance. Full selection/Delete contracts and master remain incomplete.
