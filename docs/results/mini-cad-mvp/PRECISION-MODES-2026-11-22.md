# Mini CAD precision modes — bounded runtime checkpoint

Implemented the approved Ortho/Polar90°/Grid Snap slice of the [master plan](../../plan-mini-cad-completion.md), following the [precision plan](../../plan-mini-cad-precision-modes-runtime.md). This checkpoint does not complete the master task, the full F-SNAP contract, native DWG admission or production Save.

## Result and implementation

Per-tab precision defaults to both direction modes off and Grid Snap off. Ortho and bounded Polar90° are mutually exclusive; both can be off. Pointer acquisition uses a real object snap first, refuses an unmatched explicit override, then rounds to the fixed WCS grid before projecting through the last accepted point. Mirror uses its accepted axis base. Typed absolute/relative/polar coordinates remain authoritative. Selection/Modify picking remains raw.

Canvas ghost, accepted point and displayed coordinates share acquisition. F3/F7/F8/F9/F10 work with command focus, ignore repeats/modifier chords and respect modal guards. Status controls wrap at compact widths. Mode changes preserve document/history/dirty/Redo; new tabs start with their own defaults. Configurable polar angles, UCS and OTRACK remain outside this bounded profile.

Changed four existing sources: `session.ts`, `MiniCadCanvas.tsx`, `pages/MiniCad.tsx` and `MiniCad.css`; added `precisionModes.test.tsx`. Shared core, native code/executable, security/license/vendor and frozen approval packages were not changed.

## Automated verification and review

Evidence: `debug_output/cad-mvp/precision-modes-20261122/`.

| Check | Observed result |
| --- | --- |
| Initial RED | 13/13 new tests failed before implementation |
| Initial GREEN | 12 pass / 1 fail; keyboard test passed in isolation, proving retained singleton precision in test setup |
| Deterministic setup | Explicitly initializes test precision; product per-tab retention kept |
| Inline review regression | Stationary-pointer mode change updated ghost but left displayed coordinates stale; RED reproduced, effect using acquired coordinates fixed it |
| Focused final | 15/15 pass |
| Full final | **495/495 tests, 41 files, PASS**, 148.10s; `--maxWorkers=2 --testTimeout=15000` |
| TypeScript / plain production build | Exit0 / Exit0, identical **347 source/config pins** |

The first broad run overlapped source review and is retained as `full-pre-review.*`; it is not final verification. The next run had 494 pass / one existing ordered-history integration test exceed the default5s timeout during a concurrent build. Its log is retained as `full-timeout.*`. All six history tests passed separately with the default timeout. The final full run used15s per test without a concurrent build and passed every assertion. No timeout change was made to product/test configuration. Vite retains the existing large-chunk/mixed-import warnings; Node retains the existing localStorage warning.

Inline review only, no independent agent. Additional checks cover typed-candidate retention, exact finite bounds, grid/display independence, real OSNAP priority, unmatched override, armed Transform prompts, Mirror base, per-tab ownership and exact Redo references. These automated checks supplement the native observations below.

## Native observations

Official Computer Use via `@oai/sky`, returned SmartCut HWND131176, 1073×932 main frames. DPI/client metrics were not remeasured. **73 ordered observations, 48 emitted screenshot regions, 46 unique retained image files**. Two popup captures returned both main and secondary regions; the initial evidence helper reused the same filename and retained the secondary popup in those two slots. The collision list is recorded by `verification.json`; surrounding independent main frames prove the relevant states. No screenshot was invented or reconstructed.

Clean reload discarded only the two previously agent-created clean tabs, whose files remain unchanged. Early accessibility text lagged reload/focus: observation3 still showed the old tree, observation4 showed the new controls. The actual command caret/text was checked in official screenshots. F10 inside the modal temporarily produced an empty accessibility tree; observation35 captured the unchanged dialog and Ortho state, then coordinate input recovered the tree. These observations remain in the ledger.

Observed workflow:

- Observations9–27: LINE base10,20, F8 Ortho, F10 Polar90° exclusive, F7 grid display off, F9 Grid Snap on, typed `@3,4`. Independently selected Properties showed `(10,20)→(40.5,20)`, `(40.5,20)→(40.5,60.625)`, and `(40.5,60.625)→(80,60.625)`. The fractional values are the actual native acquisition results; screen coordinate estimates were not treated as calibrated WCS measurements.
- Observations28–43: four Undo steps return0entities/clean/Redo enabled. Changing direction and OSNAP retains Redo. Center draft/check/Cancel/reopen leaves Center off; check/Apply/reopen shows Center on. F10 during the dialog leaves Ortho selected. No document transaction is created.
- Observations44–51: new tab B starts Ortho/Polar/Grid Snap off, grid/OSNAP on and no history. Its committed LINE is independent. Dirty-close Cancel retains B's LINE and active command; explicit Discard closes B only, restoring A's Ortho/Grid Snap, hidden grid, OSNAP off, clean state and Redo.
- Observations53–64: with OSNAP off, explicit Center override on an empty drawing refuses a canvas point despite Ortho/Grid Snap being enabled; the first-point prompt and override remain. Explicit13,27 previews and accepts, consumes the override and creates no entity. A second Center override is canceled with Escape; idle/clean/Redo and disabled override control return.
- Observations65–69: four Redo steps restore the four original LINE transactions despite precision/settings/Cancel/new-tab/Discard activity. Properties of the fourth LINE show `(80,60.625)→(83,64.625)`, confirming typed input bypasses modes and survives Redo.
- Observations70–73: final four Undo steps restore one clean Drawing1,0entities/0selected, Select idle, empty command, current0/one layer,400%, Undo disabled/Redo enabled. Ortho and Grid Snap remain on; Polar/grid display/OSNAP off; running Endpoint+Midpoint+Center retained; no override.

No file export/quote Apply/database write occurred in this slice. Original source/error fixtures and prior outputs remain hash-identical. No external CAD/AUDIT was available.

## Acceptance disposition and next work

`MVP-SNAP-02` is PASS for the bounded planar-mm profile: actual settings Apply/Cancel, one-shot accept/cancel/refusal, mode exclusivity, independent grid display and Redo retention are observed. Original matrix becomes **12 PASS / 18 NOT_RUN**. The 46 complete approved function contracts remain NOT_RUN: locked/hidden/full eligibility and additional lifecycle branches are not inferred from this slice. `MVP-CLOSE-01` gains actual Discard evidence but retains NOT_RUN because native failure/newer-revision branches remain unobserved.

The next authorized slice is [selected create-only DXF destination](../../plan-mini-cad-dxf-destination.md), followed by remaining editing/integration/release acceptance. Independent native DWG preservation, external corpus, regeneration, loaded graph/history and production Save remain gated. Local Rust exists; missing external CAD does not prevent continued local work.
