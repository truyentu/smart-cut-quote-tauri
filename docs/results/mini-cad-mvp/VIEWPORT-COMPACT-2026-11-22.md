# MiniCAD viewport compact acceptance

Bounded native acceptance only. **MVP-VIEW-01 remains NOT_RUN**; original totals20PASS/10NOT_RUN and all46fullcontractsNOT_RUN are unchanged. Master plan remains incomplete.

## Observed results

Existing returned HWND329284, qualified four-types.dxf AC1021/mm,4entities/2layers/currentCUT. Other sessions4195862/525134 received no input. Baseline screenshot1073×932. A supported LINE color change to#0000ff followed by Undo seeded Redo; original LINE10,20→50,20,layer0/#a4e7c2/ByLayer restored before resizing.

At **747×932**, ribbon wraps into rows and Fit displays all four entities inside the canvas. Wheel in/out visibly changes geometry scale. After wheel, clicking the circle adds it to selection; Escape clears, a second click selects circle alone. Properties confirms center95,35/R12/CUT/ByLayer/effective#ff0000. Toggle Properties hides/shows inspector; its internal scroll reveals geometry. LINE prompt, typed25,45 preview, cancel-preview then cancel-tool remain usable, preserve4entities and restore toolbarRedo. No geometry was committed by this draw probe. Compact footer hides Select/zoom percentage text; those labels are not certified at this width.

## Recovery and scope limits

Initial border drag returned without resizing. System menu Size→Right→click produced747×932. The attempt to restore original size did not succeed: drag endpoint1071 lay outside current747px bounds and was rejected; completing native Size mode yielded357×932. The incidental357px screenshot shows horizontal overflow and a Properties overlay; that width is not accepted. Used desktop-app-recovery: fresh official inventory/get_window/activate, then Maximize. Final main screenshot1080×1880, plus a16×16 auxiliary capture. These are returned screenshot dimensions, not measured client bounds or DPI. Exact original1073×932 restoration remains open.

At maximized layout, AX Fit input returned without visibly fitting. A fresh screenshot-1 coordinate click on visible Fit produced504% with all geometry visible. Subsequent screenshot-1 coordinate Redo restored only the seeded blueLINE transaction,4entities/dirty,10,20→50,20/layer0/ByLayer; Undo restored#a4e7c2/clean/Redo. Final Escape leaves4clean/0selected/CUT/Selectidle/emptycommand/Advancedclosed/Redo. No file save/export occurred.

Sky DragInput exposes no mouse-button or held-key parameters, so actual middle-button drag pan is untested. WindowState exposes no DPI/client-bounds measurement. Do not infer those cases from wheel, Fit or source inspection. Additional height and very-narrow layout permutations remain open.

39observations/36inputattempts/34returned/2errors/49images/40distinctcontents. Errors retained: WebView color-popup hit-target refusal during seed (fresh observation then Return confirmed the staged option), and out-of-bounds restore drag. Both after-states were captured; returned input alone is not acceptance. Initial kernel reset executed no input and setup retry recovered.

## Verification and preservation

Evidence: debug_output/cad-mvp/viewport-compact-20261122/. Preparation pins373frontend sourcefiles/188prior evidencefiles/46servedfiles. Fresh audit verifies unchanged source/config/deployment, HTTP index/assets,29native and551protected pins through the existing preservation chain, nativeR42clean, HEAD/index and source fixtureSHA7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e. Old reports, screenshots, verifier outputs and snapshots retained; mutable status is prepended and master/gates/checklist appended.

No product or build change. Prior42files/515MiniCAD tests/typecheck/build are source-identical historical results; they were not rerun during this UI-only slice. No agents/staging/commit/install/download/deletion/cleanup. No shared core/native/vendor/license/security changes.

Verifier development failures retained: first redirection assertion found the output expression twice (one nested literal plus executable write), so only the final executable occurrence is redirected; next audit found two real inputerrors omitted by its initial count assumption, now explicitly checked. A diagnostic node-e command lost quotes under PowerShell and was replaced with read-only ConvertFrom-Json inspection. No pinned old audit was executed directly or overwritten.

## Remaining gates

Actual pan, DPI/client bounds and exact window-size restoration prevent full View acceptance. Next local coverage: Selection/Snap/Cancel and observable failure branches. Remaining manual interleavings/held input/hover and broader numeric cases stay open. NativeDWG corpus/privatecontext/regeneration/admission/loadedgraph/Save, license service/actualDB, production/signing/engines/install/cleanmachine remain incomplete. User has no externalCAD; local Rust exists. Do not ask again for the unavailable externalCAD or claim master completion.
