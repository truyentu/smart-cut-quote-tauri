# Mini CAD final local acceptance — 2026-11-22

Local acceptance and review preparation are recorded below. The master objective remains **incomplete**: selected output is blocked by the existing license service; native DWG preservation/Save, remaining full UI contracts and clean-machine release are not accepted.

[Master plan](../../plan-mini-cad-completion.md) · [Slice plan](../../plan-mini-cad-final-local-acceptance.md) · [Matrix](../../mini-cad-mvp-acceptance-matrix.json) · [Remaining gates](COMPLETION-NATIVE-GATES-2026-11-22.md).

Evidence: `debug_output/cad-mvp/final-local-20261122/`. Project date is UTC+7; machine-readable timestamps remain UTC. No product source changed during this slice. No agents, staging, commits, installation, deletion or license/security changes.

## Automated verification

| Run | Result | Interpretation |
| --- | --- | --- |
| Whole frontend,2workers,15s test timeout |653PASS/29FAIL/682tests,50files; exit1 |28documented DB-init failures plus one quoteEditFlow UI-wait failure |
| quoteEditFlow isolated,1worker |8/8PASS; exit0 |Extra failure did not reproduce in isolation |
| Whole frontend,1worker,15s test timeout |654PASS/28FAIL/682tests,50files; exit1 |Exactly21DuplicateDetection+7EditCost known DB-init failures; MiniCAD/quote flow passed |
| Evidence-only integration/inventory probes |15/15PASS; exit0 |Three quote refusal probes plus12fixture probes; separate from maintained totals |
| Prior maintained MiniCAD suite on identical source |507/507,42files; exit0 |372source pins rechecked against retained run; not rerun here |
| Prior TypeScript/plain Vite build on identical source |exit0/exit0 |Retained source-consistent logs/artifacts |
| Prior Rust disk helpers/offline native check/build |12PASS/exit0/exit0 |29native/config pins and EXE rechecked; not rebuilt here |

Exact commands/source pins/logs: `product-final.*`, `quote-edit-repro.*`, `product-serial.*`, `inventory-policy-complete.*`; prior build records under `../dxf-destination-20261122/`. All current wrappers report source consistency. The two-worker wait failure is retained as timing sensitivity; root cause is not established. No unrelated shared-core change hides the28baseline failures. The whole product suite is **not green**.

## Native inventory

Current HWND525134/source-consistent debug EXE; real Windows Open picker and rejection dialogs. Every rejected input exposes only **Giữ bản vẽ hiện tại**. It never becomes a writable document, so edit/export is inaccessible for that input. Keep returns to original clean `four-types.dxf`,4entities,0selected,currentCUT,2layers,Undo disabled/Redo enabled.

| Input | Concrete refusal | Observation |
| --- | --- | --- |
| Explicit inches |$INSUNITS must be4/mm |77 |
| LWPOLYLINE bulge |bulge/width/elevation/thickness unsupported |81 |
| LWPOLYLINE width |same qualified-polyline refusal |85 |
| LINE nonzeroZ |only WCSXY supported |89 |
| INSERT |unsupportedINSERT counted |93 |
| HATCH |unsupportedHATCH counted |97 |
| Raw OBJECTS/DICTIONARY |SECTIONOBJECTS unsupported |101 |
| DOTTED resource |unsupported linetype |105 |
| TEXT |unsupportedTEXT counted in6entities |110 |
| Missing units |$INSUNITS must be4/mm |115 |
| XDATA1001 |XDATA/private/resource unsupported |119screenshot/120stableAX |

All12fixture hashes, copied originals and retained source are audited. Historical fixture metadata incorrectly calls ByBlock unsupported; source inspection and the corrected probe establish **ByBlock is deliberately supported and round-trips raw color**. Native ByBlock Open was not run. Initial generator/setup and incorrect-expectation failures remain in `inventory-policy*`; final15probes pass without product changes.

**MVP-INVENTORY-01 PASS for this bounded generated DXF profile**: all named units/content families have concrete native whole-file rejection, no admitted projection, unchanged source hashes and no selected output/stage. This does not certify arbitrary DWG/private semantics or full F-INVENTORY. Original matrix becomes **13PASS/17NOT_RUN**; all46complete approved contracts remain NOT_RUN.

## Selection, layers and lifecycle

- Distinct LINE then CIRCLE clicks add selection; empty background and idleEscape clear. Current0 plus lockedCUT leaves CIRCLE inspectable at95,35/R12; Move and Copy refuse. Mixed editableLINE+lockedCIRCLE Move refuses as a whole.
- CUTOff prunes selection; Freeze whileOff followed byOn keeps it frozen. ALL selects only visibleLINE while4total remain. FiveUndo restore clean source/currentCUT/on/thawed/unlocked.
- Properties hide/show, Fit635%, wheelzoom698%, Fit635% and subsequent LINE pick retain10,20→50,20. Actual LINE Move by@5,10 commits15,30→55,30. Sidebar toggle, maximize and restore retain usable Undo/Redo. Properties confirms committed coordinates. FinalUndo restores clean source; idleEscape clears selection.

Other full cases stay NOT_RUN: opaque native IDs/Map identity, Draw+Move across full lifecycle, source-loaded hidden/frozen/locked flags, all prohibited writes, Shift-remove, pan,compact client/DPI and held-input/hover contracts are incomplete.

121ordered observations,111uniquely named screenshot files,83distinct file contents. Main normal capture1073×932/maximized region1080×1880; transient regions include16×16,178×145,611×893. These are capture dimensions, not measured client/DPI. Byte-identical repeated observations remain separate files.

Recovery notes in `native-acceptance.json`: two maximized coordinate actions rejected against16×16first region; fresh observations/keyboard system-menu Restore recovered. One invalid helper callback window argument sent no input and was corrected. One stale filename AX index refused; refreshed picker/focus preceded typing. AX occasionally lagged screenshots; refresh without input replay obtained stable state. Idle kernel reset recovered through freshly returned windows/retained ledger. Official API lacks separate held-Shift,middle-button drag,hover-only input. No new Delete action. Ledger labels and original tool calls describe the sequence; ledger is not a raw SendInput argument trace.

## SmartCut integration

| Maintained test/actual production path | Covered contract | Limit |
| --- | --- | --- |
| quoteApply→quoteEditBridge/quoteStore |Qty7,Bend,SUS304/thickness3/laser/markup15;IDs/order/settings;cost/cache invalidation;multipart handles;source/disk/corrupt/settings/draft/document failures;idempotency |MockDxfIO;no native persistence/DB certification |
| quoteAdd→quoteBridge/store |Add once,stable draft/receipt;old rows/order/settings;stale/conflicting receipts refuse |Mock persistence |
| newPartFlow UI |VerifiedAdd,Back/reentry,open contour,disk failure,cross-tab late result |Mock persistence |
| libraryReturn→PartLibrary lifecycle |Delayed row focus/prior selection retained |MockGrid/database |
| quoteEditFlow UI |Actual bridge route,Apply failure/unmount/reentry |MockI/O;2worker wait issue retained |
| Three extra bridge/store probes |NewPartARC/otherlayer and EditApply qualifiedARC/multilayer refuse before outputI/O;rows/source retained |Policy probes only |

`partDocument.ts` refuses ARC,non-layer0/nonmatchingcolor and hidden/locked input before contour conversion. `createApplyRequest` serializes/checks document and analyzes contours before exportI/O. Rich DXF support therefore does not silently flatten into quote contours. Actual native non-default settings/DB readback/fault/restart acceptance remain open.

## Development review artifact

Retained `review-artifact/`:18files/34,396,467bytes. ZIP `mini-cad-development-review-20261122.zip`:11,744,811bytes. Independent ZIPCRC/every entry SHA readback passed; final audit rechecks all file/ZIP hashes.

- Manifest SHA256: `b7a78c2bcf6e8cfc111b85e587dc8eca0a4cf04cc5ccdf6348f362bbfe663b61`
- ZIP SHA256: `d146f59ed6222ca4ea5ce4f95337cdd17bd4e682f94714f09646a20694dccb2b`
- EXE SHA256: `f9f9c068784f2857e8677416eca2360fda623dc34d1ae774cfe6df77d2c94674`
- Source fixture SHA256: `7022f26a52d1d668db97b367d9e2d142dfb6a39699759fbed6a23f58da72905e`

**Development review only**, not standalone/installer. Includes pinned nativeEXE/plainfrontend,fixture,build evidence/source pins,manifest,README and loopback-only Node host. No credentials/activation/quoteDB/vendor runtime. Host syntax passed; copied host/package not launched/installed. Existing source EXE loads localhost1420.

Rust/Cargo1.100.0 exists under sibling`../.tools`; native check/build passed. TauriCLI2.9.4 help/cachedtauri2.9.3 production-build behavior and NSIS/WiX inspected. Production asset embedding needs the supported CLI build; no guessed Cargo feature/config fix. ODAresource contains onlyREADME/noengine. Source dxf-converter/sparrow binaries are absent from the review snapshot. Diskfree fluctuated2.10–2.66GB(last2,642,702,336bytes),existing isolated target3.96GB/oldertarget11.34GB retained. Fresh standalone build/package not attempted in this headroom. See [release checklist](CLEAN-MACHINE-CHECKLIST-2026-11-22.md).

## Integrity and remaining work

`verification.json` checks372source pins,551protected excluding three previously authorized destination-native files,15older protected,29native/config build pins,HEAD/index,R42clean,original fixtures/prior outputs/old+currentEXE,served assets,all12inventory fixtures,review manifest/files/ZIP,unique screenshots and exact historical `PROJECT_STATUS.md.before` suffix. Prior destination verification remains byte-identical. Output directory still contains only42-byte preexisting target; no selected output/stage.

Remaining17original cases are individually tracked in the matrix: staleOpen,appearance/layer admission,lifecycle,view,selection1/2,snap1,input,cancel,copy,delete,history1,eligibility,exports1/2/3,close. Automated coverage/prior bounded observations do not replace unobserved UI/identity/fault branches. Full46contracts/nativeDWG productionSave remain unaccepted. User confirms no additional independent CAD environment; retain corpus/private-context/regeneration/AUDIT and clean-machine gates. No native writable admission enabled.
