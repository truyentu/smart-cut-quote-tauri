# Mini CAD point-input acceptance — 2026-11-22

**MVP-INPUT-01 PASS within the generated planar-mm DXF profile.** Original matrix14PASS/16NOT_RUN;46full approved contracts/nativeDWG/productionSave remain unaccepted. [Plan](../../plan-mini-cad-input-final-acceptance.md) · [Master](../../plan-mini-cad-completion.md) · [Previous local report](FINAL-LOCAL-2026-11-22.md).

Evidence: `debug_output/cad-mvp/input-final-20261122/`. No product source edits,new build/test run,file export or quote/database action. Uses the identical372source/29nativepin build and existing HWND525134,1073×932capture region. Actual client/DPI not asserted. Earlier test results remain as recorded,including28wholeproduct DB-init failures and the two-worker wait observation.

| Actual native sequence | Observed result |
| --- | --- |
| LINE,10,20 preview,Enter |First point10,20; no new entity |
| @5,-2 preview,Enter,Escape |One newLINE; inspected Properties Start10,20/End15,18 |
| OneUndo |Original4entities/clean/Undooff/Redoon |
| LINE,10,20,then@10<90 |Preview10,30; still4entities |
| Replace valid preview withNaN,20,Enter |Preview removed; concrete invalid-coordinate error;4entities/clean; no stale point commit |
|1000001,20;1e309,20;10,,20,each followed byEnter |Out-of-range,overflow and malformed input refuse; same base retained,no added entity |
| Correct to@10<90; click visible sourceLINE endpoint at screenshot372,702 |Typed10,30 accepted despite distinct pointer candidate; after commit native tooltip shows endpoint50.000,20.000/OSNAPon |
| Escape continuation;select verticalLINE |Properties Start10,20/End10,30; one newentity |
| Undo,Redo,Undo |4clean→5dirty→4clean; no extra transactions from errors/cancel |

Point-preview rows change canvas height; coordinates used the immediately preceding screenshot. Properties sidebar scrolled once to display both ends. Early focused-elementAX remained the document while the screenshot confirmed the actual command-field caret; subsequent input field values were observed. No input failure/replay occurred in this slice. A read-only shell inspection attempt hit a PowerShell pipeline encoding/regex error; corrected ASCII inspection affected no app/product data.

34ordered observations,32actual input actions,24unique screenshot files. `actions.json` records each exact callback,pre/post observation IDs,time and observed outcome; `live-observations.json` records AX/window/capture paths. Geometry numbers,previews,invalid-input errors,typed priority and final history were inspected in native screenshots/AX. This bounded original input case does not imply every tool/precision/tolerance/source/layer combination or opaque identity contract passes.

`verification.json` audits372source/29native/551protected/15older pins,HEAD/index,R42clean,input/prior-output/old+currentEXE,served assets,previous report/review manifest/files/ZIP,prior verification SHA,unique images,action ledger and exact historical status suffix. Original sourceSHA remains `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e`; selected output directory still contains only the preexisting target,no output/stage. Final source4entities/0selected/clean/currentCUT/2layers/635%/Selectidle/Propertiesopen/inputempty/Undooff/Redoon.

Remaining16original cases: staleOpen,appearance/layer admission,lifecycle/view,selection1/2,snap1,cancel,copy,delete,history1,eligibility,exports1/2/3,close. Selected output remains blocked by the unchanged license service; actual native DB/non-default Apply,restart/faultR+1,standalone/cleanmachine and independentDWG corpus/privatecontext/regeneration/Save remain open. Master objective incomplete.
