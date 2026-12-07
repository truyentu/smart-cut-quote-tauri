# Mini CAD precision input implementation plan

2026-11-21. Continue the authorized unfinished MVP tasks inline, using the existing main app working tree as required by the runnable MVP plan. No agents, staging, commits, installs, deletion or native DWG changes. Preserve previous source edits and approved packages. Baseline: `debug_output/cad-mvp/precision-input-20261121/baseline-hashes.json`.

**Goal:** implement the approved F-POINT-INPUT preview/accept and F-UNDO/F-CANCEL transient lifecycle for current Draw/Move/Copy tools.

**Authority:** `approved/CAD-SELECTION-SNAP-UNDO/B01/SPEC.md` F-POINT-INPUT/F-UNDO/F-CANCEL and `approved/CAD-DRAW/B01/SPEC.md` F-DRAW-INPUT. No layout redesign or expanded geometry/file admission. Existing user approval to continue applies to these already approved contracts.

**Architecture:** typing in the existing command field prepares a candidate without accepting it; Enter accepts, retaining the existing one-Enter command workflow. The session owns the candidate and its document/tool/base identity. Canvas ghost and command-area coordinates use that same candidate, ahead of pointer snaps. Invalid edits remove the previous candidate. Escape/Undo cancel a pending candidate before affecting accepted points/history. Commands and the explicit session `submit` API remain compatible; the UI uses guarded `submitInput`.

**Tech stack:** installed React/Konva/Zustand, TypeScript/Vite/Vitest, existing Tauri executable and documented Computer Use API.

## Task 1 — behavioral RED

- [x] Add `smart-cut-quote/src/components/mini-cad/__tests__/precisionInput.test.tsx`. Exercise real command field, session/store and canvas event handlers; mock native Konva rendering only. Assert no geometry/history during typing, absolute/relative/polar preview, Enter acceptance, circle-radius preview, invalid/empty replacement, explicit-coordinate priority, and stale-context rejection.
- [x] Add session cases for Escape/Undo preview-first behavior, preserved Redo, tool/document/base/selection changes and candidate isolation from camera changes.
- [x] Run from `smart-cut-quote/`: `node node_modules/vitest/vitest.mjs run --configLoader native --maxWorkers=1 --testTimeout=15000 src/components/mini-cad/__tests__/precisionInput.test.tsx`. Retain expected missing-behavior failures under the evidence folder before implementation.

## Task 2 — implementation and GREEN

- [x] Modify `smart-cut-quote/src/components/mini-cad/session.ts`: prepare/get/accept/clear typed candidates, capture geometry/base/tool identities, reject stale acceptance, and cancel preview before Escape/Undo. Keep snapshots transient and preserve committed entities/selection/history.
- [x] Modify `smart-cut-quote/src/pages/MiniCad.tsx`: prepare on field change; submit through guarded candidate acceptance; clear command text on cancel/Undo/tool change. Expose a compact coordinate preview in the existing command area and clear candidates before modal file/settings operations.
- [x] Modify `smart-cut-quote/src/components/mini-cad/MiniCadCanvas.tsx`: share typed candidate between ghost and point acquisition, suppress conflicting hover snap markers. Modify `MiniCad.css` only for the existing preview strip.
- [x] Run the focused test above to GREEN, then run all Mini CAD tests and `node node_modules/typescript/bin/tsc --noEmit`. Fix meaningful failures before proceeding. Build additively with `node node_modules/vite/bin/vite.js build --configLoader native --outDir ../debug_output/cad-mvp/precision-input-20261121/frontend-dist --emptyOutDir false`.

## Task 3 — live validation, review and checkpoint

- [x] Inventory current native windows; no SmartCut window was returned and browser host is unavailable at preflight. Start only a disposable SmartCut session after the verified frontend is served locally. Preserve user data and app protections. Use only documented Computer Use input; no custom pointer transport.
- [x] Verify actual keyboard preview/Enter/cancel/history and, if native capture/coordinates recover, required click/window/crossing/snap cases. Otherwise retain BLOCKED/UNVERIFIED and continue independent checks; do not retry the exhausted recovery sequence without an environment change.
- [x] Review modified sources inline against the spec and stale/history boundaries. Recheck index, approved SPECs, APPROVALS, Cargo and native EXE hashes against baseline.
- [x] Add an honest result report, update matrix isolated-slice evidence and prepend `docs/PROJECT_STATUS.md` while preserving historical bytes. Do not promote original MVP cases or full contracts from unit evidence alone. Native DWG/production Save stays BLOCKED.

## Follow-on order

After this slice, finish outstanding real-input MVP acceptance, then File/session → Selection/Snap/Undo → Draw → Modify → Layers/Properties. Keep broad native DWG preservation/transaction/Save at M4 and advanced tools at their approved milestones. This plan does not certify those features or all 46 contracts.

## Result — 2026-11-21

Implementation, inline review and bounded native validation completed. [Report](results/mini-cad-mvp/PRECISION-INPUT-2026-11-21.md). Added 17 precision tests; final 48 focused/146 full regressions PASS, TypeScript/build exit 0. Current native capture/click/drag works; keyboard preview/accept/cancel/history, radius and analytical selection/snaps observed. Native Shift/hover/zoom/drag-cancel and remaining full-case branches stay UNVERIFIED. Original MVP/full-contract and native DWG gates remain open.
