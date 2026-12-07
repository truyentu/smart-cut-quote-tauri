# MiniCAD large-geometry Fit — 2026-11-22

Zoom to fit now displays the valid R1,000,000 mm circle in full. MiniCAD uses the same final scale for viewport centering and rendering, wheel zoom supports that scale, and the footer shows a positive fractional percentage.

## Change and verification

- Only MiniCAD: MiniCad.tsx, MiniCadCanvas.tsx, two existing regression files and new viewportCamera.ts. Shared core/native/vendor/license/security/frozen contracts are preserved.
- Root cause: shared Fit centered with raw scale then clamped displayed scale to0.1; wheel separately clamped0.1 and footer rounded tiny percentages to0. Local helper uses min1e-8/max50, Fit cap10 and50px padding (bounded for tiny viewports). Conservative ARC bounds and all-entity inclusion retained.
- RED:4failed/13passed, covering million-circle extents/fractional label and real wheel handler. Focused GREEN17passed; final18passed including empty/invalid/tiny viewport. Full MiniCAD42files/515tests passed on consistent pins. TypeScript and isolated Vite build exit0 on the same pins. Expected localStorage/Tauri-import/chunk warnings retained. Whole-product historical DB failures were not rerun or declared fixed.
- Inline source diff review retained, no agents. Regression asserts strict document/history/selection/layer references and exact WCS wheel anchor. No product edits after these checks.

## Native acceptance

New HWND329284, separate from retained4195862/525134. Observation8 shows the entire C2P circle centered in viewport at0.0191%; endpoints-1000000,0 and1000000,0. Observations9/10 wheel at off-center point550,540 show0.021%/0.0189%, no10%jump. Native evidence is visual and bounded; exact anchor identity is automated evidence.

Properties show center0,0/R1000000,layer0/#a4e7c2/ByLayer/ByLayer. Full localUUID 1505d003-9624-4a98-a2f2-757042fd58fe appears before and after Undo/Redo. OneUndo returns emptyclean;Redo restores sameUUID/inspectedgeometry/styles;finalUndo clean. Clean scratch closed. Qualified immutable AC1021/mm source four-types.dxf opened through picker and inventory; normalFit506% shows LINE/CIRCLE/ARC/closedstraightPolyline,4entities/0selected/CUT/clean,Undooff/Redooff. Both older instances received no input.

33observations/31inputattempts/29returned/2cached-native-indexerrors;39images. Errors and recovery retained. Runtime reset before initialization, rejected eval helper rewrite, stale extra diagnostic print and missed edge selection are explicitly recorded in session-summary.json. No unknown input result was silently treated as successful.

## Preservation and deployment

Evidence: debug_output/cad-mvp/large-geometry-fit-20261122/. Source before-bytes pinned for4existingfiles; current373pins independently verified against tests/build/review. Legacy resource audit executed read-only in memory with explicit before-snapshot exceptions for those4files and the served index; original verifier/results are unchanged. Its historical applicationCodeChanged flag describes its own baseline only. Current verification.json describes this change.

Added2frontendassets;43olderassets preserved. Backed-up index, exact HTTP JS/CSS hashes verified. Temporary test-server root-to-/cad startup navigation restored to exact built index before acceptance; no product routing change. Retained native EXEs/installers/toolchain/resource payloads/inputDXFs/HEAD/index/R42/protected files and earlier evidence checked. Source SHA7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e remains unchanged.

## Remaining gates

This resolves the observed large-circle Fit defect within the tested profile. Matrix remains20PASS/10NOT_RUN;all46fullcontractsNOT_RUN. Broader view/DPI/pan/heldinput/hover/fault/interleaving/numerical permutations remain open. NativeDWG corpus/private dependencies/regeneration/admission/loadedgraph/Save, selectedpublication/license/actualDB, production/signing/engines/install/clean-machine acceptance remain incomplete. User has no independentCAD; Rust exists locally. No staging/commit/install/download/deletion/cleanup. Master plan remains active.
