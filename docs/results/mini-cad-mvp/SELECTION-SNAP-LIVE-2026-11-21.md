# Mini CAD selection/snap: disposable desktop session

2026-11-21. Result: new bundle running; native file Open and keyboard settings smoke observed. **Actual mouse selection, window/crossing drag, hover marker and snapped click acquisition remain BLOCKED/UNVERIFIED.**

The existing localhost:1420 task server PID12884 now serves `index-D_694KbB.js` and `index-Dh4Q8yu1.css`. Assets were added without removing old assets; previous index backed up. A new SmartCut PID9464/HWND984484 was launched. Existing windows788222/132434/67088 were not reloaded. Native EXE was not rebuilt.

Official Computer Use native capture returned `FrameArrived timed out: timed out waiting on channel`; its single pointer attempt on this session returned `coordinate input geometry is unavailable`. No uncertain click replay or custom input bypass. Existing guarded `scripts/cad-ui-capture.py` supplied capture-only GDI images, all opened and inspected. Pillow13.0.0 was installed only in evidence-local `python-deps` because system Python3.15 lacked Pillow; global Python/app dependencies were untouched.

## Observed on the actual application

| Check | Result | Evidence PNG |
| --- | --- | --- |
| Keyboard navigation Dashboard → Mini CAD | OBSERVED | `20261121T050404-51b91937`, `20261121T050419-90203206` |
| Ctrl+O → native file picker → inventory → explicit Open | OBSERVED, 4 entities rendered | `20261121T050612-f257064f`, `20261121T050640-a14cdf31` |
| Snap defaults | Endpoint/Midpoint on, Center off | `20261121T050704-aa68e4fb` |
| Toggle Center, Escape, reopen | Draft canceled; Center off | `20261121T050858-9e3c7720`, `20261121T050922-6f68df54` |
| Toggle Center, Apply, reopen | Center on | `20261121T050941-27a84b0a`, `20261121T050955-6154c914` |
| Restore Center off, Apply, reopen | Defaults restored | `20261121T051013-d546a525` |
| Close dialog and leave fixture ready | 4 entities, 0 selected; clean tab; Undo/Redo disabled | `20261121T051024-f4b118d1` |

Images are under `debug_output/cad-mvp/selection-live-20261121/` with identity/bounds/DPI/hash sidecars and a visual-inspection manifest. Client1080×1857/DPI96; viewport zoom271%. Accessibility focus reports were stale/generic despite keyboard working; outcomes above rely on inspected GDI frames, not AX focus claims. Cancel **button** and focus-wrap were not separately exercised; the cancellation check used Escape.

## Fixture and remaining acceptance

`selection-snap-fixture.dxf` is a locally generated AC1015/mm/layer0 fixture, independently parsed with installed dxf-parser, not an AutoCAD export. SHA256 `fd4ea7d293eba9a4a855ddfd3540328b9f7a8a37f7d493fdcda42d322408b82a`. It contains closed rectangle handle20, diagonal LINE21, short LINE22 and CIRCLE23; `fixture-manifest.json` records coordinates and precise window/crossing/snap expectations.

Pending actual pointer checks: additive pick/Shift removal/empty clear; window rectangle; crossing short line without diagonal bounding-box false positive; closed-polyline closing edge; circle-interior exclusion/circumference intersection; Endpoint/Midpoint/Center hover marker and acquired coordinate agreement; Escape/Undo during drag. Keyboard preferences smoke does not certify these behaviors. Need working official pointer geometry or separately documented manual results; no new transport was invented.

No product code changed in this run. Previous 18 focused/129 full tests, TypeScript and frontend-build evidence belong to the implementation run and were not rerun here. Fresh verification is deployed artifact/file/hash checks plus the desktop observations above. No quote/database Save, drawing export/write, geometry edit, staging, commit, deletion, license/security change or agents. Session left open with clean fixture for the pending pointer tests.

Original30 MVP cases and all46 full-contract statuses unchanged; overall `M2_DXF_SUBSET_PARTIAL`. Loaded native DWG transaction/production Save remains BLOCKED. Plan: `docs/plan-mini-cad-selection-snap.md`; prior implementation report remains valid historical evidence.


## Connection recheck after user resume

Official inventory still returns HWND984484/PID9464 at /cad with the same clean4entity fixture. User reports physical mouse works (MANUAL, not automated acceptance). Browser inventory additionally returned `The browser access host is unavailable`. GDI correctly blocked initial nonforeground and partly offscreen window; official Raise/system-menu Maximize/Escape restored unobstructed1080x1857/DPI96 capture, opened and inspected. No native screenshot/click/drag retry, no CAD editing input and no product changes. Source/SPEC/index/APPROVALS hashes remain baseline-identical. Evidence: `debug_output/cad-mvp/selection-pointer-recheck-20261121/connection-check.json` and `20261121T052204-f232cd49.png`. Asked for a proposed Codex-client restart while retaining SmartCut; host restart is not exposed by the current API. Restart and pointer recovery remain unverified.


## Fresh connection after client restart

User confirmed reopening Codex. Fresh cua_repl initialization/inventory reacquired the same HWND984484. Official Raise succeeded; one fresh native screenshot returned `FrameArrived timed out: timed out waiting on channel`; after fresh AX observation, one Select tool click returned `coordinate input geometry is unavailable`. Browser inventory still reports `The browser access host is unavailable`. Final AX retains clean4entity fixture,0selected and disabled Undo/Redo. No fresh image was produced; this follow-up makes no visual/pointer PASS claim. Client restart did not resolve the transport failures. No product changes or repeated restart requested; source/SPEC/index/APPROVALS hash checks passed. Evidence:`debug_output/cad-mvp/selection-client-restart-20261121/result.json`. Autonomous desktop pointer acceptance requires external runtime repair; current APIs expose no host-repair operation.
