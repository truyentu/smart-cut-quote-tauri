# Mini CAD completion — file/session and DXF persistence checkpoint

Date: 2026-11-22 (+07). [Master plan](../../plan-mini-cad-completion.md) · [Matrix](../../mini-cad-mvp-acceptance-matrix.json) · [Evidence](../../../debug_output/cad-mvp/completion-20261122/).

This is a progress checkpoint, not acceptance of all remaining Mini CAD tasks. The native DWG preservation/loaded transaction/production Save gates remain open. No independent agents were used.

## Implemented and verified

- Independent drawing tabs own their controller, committed entity Map/history, camera, selection, editor settings, layer document/isolation, source/baseline, export receipt and quote context. New creates a new empty mm tab. Open confirms inventory and creates a new tab while retaining the old one; only an untouched initial scratch is reused.
- Tab switching cancels uncommitted work. Open responses are bound to a context token and exact Map, covering A→B→A and edit→Undo even when geometry fingerprints match. Canceled picker/read/confirmation cannot publish an old result.
- Dirty close offers Cancel, Discard and verified **Export copy & close**. Save remains disabled. Export receipts identify the exact document, Map and layer fingerprint. An older successful export cannot close newer work. Write/readback/publication errors retain the document and visible error.
- Qualified ASCII DXF ARC persistence is analytical: radians in the editor, degrees in DXF. The writer checks WCS XY/+Z, finite nondegenerate geometry and supported tags/resources rather than tessellating the arc.
- Document-aware DXF layer/style persistence supports multiple ASCII names, current layer, membership, independent On/Freeze/Lock, ACI 1–7, AC1021 RGB, Continuous and the exact Dashed 6/-3 pattern, supported lineweights, and raw ByLayer/ByBlock. Unknown/private/xref/resources reject the entire qualification. Existing entity handles and unaffected entity records are retained within this flat admitted profile.
- Future drawing defaults, camera, view mask and history remain session-only and are stated in the UI. Export creates a separately named managed copy and never changes the opened source path, source clean marker or dirty status. There is still no user-selected export destination.
- New Part reentry preserves inactive dirty tabs. Quote Edit resumes its matching tab. Late Add/Apply results require the same live tab/context/Map, including when different tabs contain identical geometry. Quote conversion retains its existing bounded contour/profile checks; ARC/layer DXF support does not broaden quote conversion silently.

## Automated evidence

`full-final.json/.log`: **480/480 Mini CAD tests, 40 files, exit 0**. Baseline was 433/34; net +47 tests. `typecheck-final` and `build-final`: exit 0. All three record the same 346 source/config pins; final verification confirms those bytes remain current.

New regression files: `workspaceTabs`, `fileRequestOwnership`, `dxfArcPersistence`, `dxfLayerPersistence`, `exportClose`, and `exportCloseUi`. Existing workspace/Open/layer/curve/New Part tests were updated for the approved tab-retention behavior. RED/GREEN logs, setup failures and the corrected type error are retained.

`product-final.json/.log`: **627 PASS /28 FAIL /655 total, 48 files**, exit 1. Failures are exactly 21 Duplicate Detection and 7 Edit Cost tests, matching the previously documented Windows baseline. They report uninitialized shared database use. The relevant shared core source pins are unchanged; no claim that the whole product suite passes.

Rust is available in the sibling project-local `.tools`, even though PATH and the default user Cargo directory do not expose it. Earlier absence checks were incomplete. The existing wrapper reports Cargo 1.100.0. No installation or toolchain/configuration change was needed. Standalone compilation of the existing `cad_part_file.rs` followed by **6/6 Rust tests PASS** verifies actual-disk creation/retry, collision preservation, invalid input/nonregular target rejection and concurrent identical publication. Logs: `backend-copy-tests.*`.

Fresh native P0 checks: **378 Rust tests PASS, 122 Python tests PASS, zero failures/ignored**. Logs are `native-p0-tests.*` and `native-p0-python.*`; this result is not a new preservation certificate. Independent native CAD/AUDIT and four external corpus groups remain missing. See [remaining gates](COMPLETION-NATIVE-GATES-2026-11-22.md).

## Native desktop observations

Official Computer Use `@oai/sky`, actual SmartCut HWND 131176, screenshots 1073×932; DPI/client bounds were not freshly measured. `live-observations.json` contains 73 ordered, timestamped observations with model-authored action labels, accessibility trees/focus and capture metadata. These are not a raw SDK input trace. Twenty-six official JPEG captures were saved and displayed for inspection.

1. Reloaded the previously clean disposable fixture onto the newly deployed frontend. Drawing1 started truly empty, mm, no Undo/Redo.
2. Drew LINE (10,20)→(50,20) in A. New created empty B with separate disabled history, preserving dirty A and canceling its LINE chain. B received CIRCLE center (95,35), R12 and Fit to 1000%.
3. A restored its LINE, 400% camera and selected object. B restored CIRCLE, 1000%, selected 0. B Undo reached empty/clean with Redo available; Redo restored the CIRCLE. A selection/coordinates/camera remained intact.
4. Closing dirty A displayed the correct target and disabled Save. Cancel retained its selected LINE/dirty/history. Reopened the dialog and used Export copy & close: a verified real DXF was created and A alone closed. B remained dirty with its CIRCLE and 1000% camera.
5. Actual native Open picker canceled by Escape while B was dirty; B geometry/history/dirty/camera remained. Opened `layers-arc.dxf`, inspected AC1021/mm, LINE1/CIRCLE1/ARC1, two layers, then explicitly opened a new tab. Dirty B survived.
6. Source tab showed current CUT, red Dashed ByLayer CIRCLE and explicit blue/Continuous/0.13 ARC. Selected ARC inspector showed center (105,65), R10, native CCW 0°→270°. Advanced Geometry preview/Apply changed radius to 15 in one transaction without changing native angles.
7. Exported the dirty source tab; its dirty star remained. Reopened actual exported bytes via inventory into a third clean tab. ARC inspector showed center (105,65), R15, native CCW 0°→270° and explicit style. Original tab/source path stayed present.
8. Returned to dirty source. Native picker opened `unknown-units.dxf`: explicit `$INSUNITS must be 4` refusal, no Open action. `unsupported-xdata.dxf`: explicit group1001/private-resource refusal. Keeping the drawing retained all three tabs, ARC R15, selection1 and Undo. Undo restored R10/clean and Redo remained available.
9. B still had its independent CIRCLE and 1000% camera. Undo returned B to empty/clean, then clean-close removed only B. Final source tab: 3 entities, selected0, clean, current CUT/two layers, Select idle, 635%, empty input, Undo disabled/Redo enabled. The reopened R15 copy remains a separate clean tab.

Native explicit Discard, inactive-tab export-close, actual I/O fault injection, delayed read/write interleavings, full layer state/ByBlock combinations and opaque exact identity comparisons remain automated-only. No new live quote Add/Apply/database mutation was performed in this checkpoint.

## Actual output/source audit

Source `fixtures/layers-arc.dxf`: SHA256 `f24c60c41e5a5899d7f104e7aa013c81796ae8709266047a2b3c0e49a99ba65e`.

| Output in managed `cad-parts` | Content | SHA256 |
| --- | --- | --- |
| `3ec0ac30-9e5d-48a7-a11f-a7ee9897c23d.dxf` | Drawing1 LINE (10,20)→(50,20), 644 bytes | `695af0bcac4f860b4756112b8011f681c5cb1c38616dce493d847ffa0abdfb77` |
| `99e20d50-d009-40b4-bc15-eec449308ff7.dxf` | LINE/CIRCLE/edited ARC, two layers/current CUT, 1256 bytes | `65d4e762e91ff4983087872cefdf0b133dc78e501dfaaa76223d6b8dc1e8ba20` |

`audit.cjs` independently parses actual disk bytes with existing `dxf-parser` and compares every raw layer/resource field as well as geometry. The styled copy differs from the source only in ARC R10→R15, four freshly allocated resource handles and HANDSEED. Entity handles/unaffected records and resource semantics match. An initial audit incorrectly expected all resource handles to stay byte-identical; six differing values were inspected and the audit was corrected to the flat-copy contract. This is not a native DWG preservation claim.

All three new source/error fixture hashes remain unchanged. Existing source fixtures, frozen approvals/specs, shared core, native/security/license/vendor sources and the native EXE are retained. `verification.json` checks 554 protected pins plus the prior 15 protected artifacts, main HEAD/index and clean native R42 worktree. Twelve of 69 baseline scoped files changed, 57 unchanged; nine new product/test files were added. No staging, commit, reset, cleanup, dependency installation or system configuration change.

## Deployment and acceptance boundary

Plain production frontend build deployed additively to the existing local 1420 server: retained 33 assets, added three; native EXE unchanged. JS `index-CTv4Jw16.js`, CSS `index-kTWmhJXR.css`. `deployment.json` records exact build/HTTP hashes and retained assets.

MVP-NEW-01 is now PASS for the bounded tab workflow: approved B02 retains the previous drawing in a tab instead of discarding on New. Other original case statuses are unchanged: **11 PASS /19 NOT_RUN**. Forty-six full contracts remain NOT_RUN. This checkpoint adds bounded evidence to File/session, inventory, tabs/cancel, ARC/geometry properties and reopen/export records; it does not infer full Save, output picker/failure, full native graph or release acceptance.

Next local work is the master plan's remaining precision/selection/lifecycle acceptance and implementation gaps, user-selected create-only DXF destination and native fault/revision acceptance, then integration/release. Native DWG loaded transactions/Save depend on the retained independent preservation/corpus/regeneration gates. The master task remains incomplete.
