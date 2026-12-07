# SmartCut MiniCAD 2D — 5-Pack Expansion (35 Approved Contracts) Master Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Follow `brand-dev-kit:brand-global-rules`, `brand-dev-kit:industrial-domain-safety`, and `brand-dev-kit:verification-before-completion`. Never delete any file without explicit user approval. Maintain GPL-3.0 clean-room discipline (zero QCAD code copied; clean TypeScript implementations with explicit tolerances `EPS = 1e-7 mm`, `ANG_TOL = 1e-9 rad`).

**Goal:** Deliver 100% end-to-end product implementation and live Windows desktop verification of all **35 APPROVED Function Contracts** across the 5 frozen MiniCAD 2D expansion packs (`CAD-PRECISION-UX-B01`, `CAD-MODIFY-CLEANUP-B01`, `CAD-PATTERN-DRAW-B01`, `CAD-ANNOTATE-BLOCKS-PLOT-B01`, `CAD-WORKFLOW-COMPLETION-B01`).

**Architecture:** Modular, immutable-snapshot CAD engine extensions inside `smart-cut-quote/src/components/mini-cad/` and `packages/core/src/lib/dxf-editor/types.ts`, preserving backward compatibility with all 58 existing test files (731 tests) while adding full 2D geometric drafting, CNC profile cleanup, pattern generation, shop annotations, reusable blocks, vector PDF output, multi-tab clipboard, and forgiving `R12..2018+` DXF round-trip support.

**Tech Stack:** TypeScript 5.8, React 19, React-Konva / Konva 10, Zustand 5, Vitest 4, jsPDF 3, Tauri v2 Native Desktop (`windows-desktop-use` live GUI verification).

---

## 1. Execution Model & Swarm Governance

1. **Coordinator (`Gemini 4 Carbon High`):**
   - Owns architecture, Milestone plans (`docs/plans/2026-11-24-*.md`), Spec Review & Code Review after every worker wave, full automated verification (`npx vitest run`, `npx tsc --noEmit`, `npm run build:no-obfuscate`), and live native GUI verification on MiniCAD via `windows-desktop-use` (`brand-windows-desktop` MCP) at the end of every Milestone (`M1` → `M5`) plus Final Master Verification.
2. **Implementation Workers (`Gemini 4 Neon XHigh` — `gemini-4-neon-xhigh`):**
   - Operate in `workspace: "inherit"` (preserving disk headroom on C: drive) under **strictly disjoint file-ownership boundaries** per parallel wave:
     - **Engine Wave (2 parallel workers per milestone):** Each worker owns exclusively new/isolated domain modules and dedicated unit test files; zero overlapping file writes.
     - **Integration Wave (1 sequential worker per milestone):** Wires the milestone's verified pure modules into shared shell files (`session.ts`, `CadEntityView.tsx`, `MiniCadCanvas.tsx`, `MiniCad.tsx`, `MiniCad.css`) and runs milestone integration tests.

---

## 2. Non-Negotiable Backward-Compatibility & Safety Invariants

To keep all **58 existing test files (`731` tests)** green while shipping all 35 new contracts:
1. **`pointSnap.ts`:** Default 4-argument call `pointSnap(point, entities, zoom, modes)` retains `8 CSS px` default aperture and initial `snapModes = ['endpoint', 'midpoint']` so `selectionSnap.test.tsx` passes unchanged; extended 5th `options?: SnapOptions` supports `aperturePx` (`10 CSS px` in extended precision mode), `basePoint` (`PER`, `TAN`), and `ignoreHatch` (`true` default).
2. **`SnapSettingsDialog.tsx`:** Keeps `Endpoint` checkbox as first focusable control and `Apply` button as last focusable control (`Cancel` immediately before `Apply`) to preserve focus-trap assertions in `selectionSnap.test.tsx`, placing `Select All`, `Clear All`, `OTRACK (F11)`, `Polar (F10)` angle selector, `Dynamic Input (F12)`, and `One-Shot` controls in between.
3. **`session.ts` (`state.precision`):** Keeps `state.precision` shape strictly `{ direction: 'none' | 'ortho' | 'polar'; gridSnap: boolean }` (`precisionModes.test.tsx` asserts `.toEqual({ direction: 'none', gridSnap: false })`). Stores `polarAngle`, `polarSoftCapture`, `otrackEnabled`, `otrackPoints`, `dynHudEnabled`, `angleLockDeg`, `lastRepeatableCommand`, and `gripState` as top-level fields on `Interaction`.
4. **`dxfDocument.ts` & `dxfOpenFlow.test.tsx`:** Keeps default 1-arg `inspectDxf(content)` and `writeDxfCopy(source, entities, layers)` strict so `dxfDocument.test.ts` and `transformRuntime.test.tsx` pass 100%; provides `inspectForgivingDxf(content)` + `writeForgivingDxf(...)` and an explicit `"Mở tương thích (Forgiving DXF)"` action in `CadFileDialogs.tsx` (never named `'Bỏ thay đổi và mở'`).
5. **`transformGeometry.ts` & `modifyGeometry.ts`:** Preserves strict 2-arg `calculateTransform(entities, request)` and `calculateModify(...)` guards for legacy unit tests while routing universal 16-entity transforms (`MIRRTEXT = 0`, `Reference`, `Copy`, `ALIGN`) and curve/bulge modifications through `universalTransforms.ts` and `breakLengthenCurves.ts`.
6. **File Safety & Clean-Room:** Zero file deletions (`Remove-Item` / `rm` forbidden without explicit user approval). Zero QCAD GPL-3.0 code copied.

---

## 3. Milestone Roadmap & Complete 35-Contract Matrix

| Milestone | Frozen Baseline | Contracts (`#1..#35`) | Detailed Plan File |
| --- | --- | --- | --- |
| **M1** | `CAD-PRECISION-UX-B01` | `#1` `F-OSNAP-EXTENDED`, `#2` `F-OTRACK-POLAR`, `#3` `F-DIRECT-DISTANCE-REPEAT`, `#4` `F-GRIPS-DIRECT`, `#5` `F-DYNAMIC-HUD-ALIASES`, `#6` `F-PRECISION-UX-LIFECYCLE` | [2026-11-24-m1-precision-ux-b01.md](2026-11-24-m1-precision-ux-b01.md) |
| **M2** | `CAD-MODIFY-CLEANUP-B01` | `#7` `F-FILLET-CORNER`, `#8` `F-CHAMFER-BEVEL`, `#9` `F-STRETCH-CROSSING`, `#10` `F-POLYLINE-JOIN-EXPLODE`, `#11` `F-BREAK-LENGTHEN-CURVES`, `#12` `F-INQUIRY-MEASURE`, `#13` `F-CNC-OVERKILL-CLEANUP` | [2026-11-24-m2-modify-cleanup-b01.md](2026-11-24-m2-modify-cleanup-b01.md) |
| **M3** | `CAD-PATTERN-DRAW-B01` | `#14` `F-ARRAY-RECT`, `#15` `F-ARRAY-POLAR`, `#16` `F-POLYGON-REGULAR`, `#17` `F-ELLIPSE-ANALYTIC`, `#18` `F-SPLINE-FIT-CV`, `#19` `F-PLINE-ARC-SLOT`, `#20` `F-XLINE-RAY-CONSTRUCT` | [2026-11-24-m3-pattern-draw-b01.md](2026-11-24-m3-pattern-draw-b01.md) |
| **M4** | `CAD-ANNOTATE-BLOCKS-PLOT-B01` | `#21` `F-TEXT-MTEXT-UNICODE`, `#22` `F-DIMENSIONS-2D`, `#23` `F-MLEADER-CALLOUT`, `#24` `F-HATCH-ISLANDS`, `#25` `F-BLOCK-INSERT-EXPLODE`, `#26` `F-PURGE-UNITS`, `#27` `F-PLOT-EXPORTPDF` | [2026-11-24-m4-annotate-blocks-plot-b01.md](2026-11-24-m4-annotate-blocks-plot-b01.md) |
| **M5** | `CAD-WORKFLOW-COMPLETION-B01` | `#28` `F-CURVES-MECH-MODES`, `#29` `F-REFERENCE-ALIGN-TRANSFORMS`, `#30` `F-CROSS-ENTITY-MIRRTEXT`, `#31` `F-PLINE-VERTEX-FENCE`, `#32` `F-BOUNDARY-CONTOUR`, `#33` `F-CLIPBOARD-MULTITAB`, `#34` `F-SELECTSIMILAR-CENTER-DIMCHAIN`, `#35` `F-FORGIVING-DXF-ACI-LTYPES` | [2026-11-24-m5-workflow-completion-b01.md](2026-11-24-m5-workflow-completion-b01.md) |

---

## 4. Per-Milestone Gate Protocol

Every Milestone (`M1` → `M5`) MUST pass all 4 gates before advancing:
1. **Spec & Code Review (`carbon high`):** Line-by-line contract verification against `docs/approved/<PACK>/B01/SPEC.md`, tolerance audit (`EPS = 1e-7 mm`), Undo/Redo & `dirty` separation audit.
2. **Unit & Regression Suite:** `npx vitest run` in `smart-cut-quote` (`0` failures across all legacy + new tests).
3. **Typecheck & Production Frontend Build:** `npx tsc --noEmit && npm run build:no-obfuscate` (`exit 0`).
4. **Live Windows Desktop Verification (`windows-desktop-use`):** Launch/focus native `SmartCut` Tauri window, open `/cad` (`MiniCad`), interactively test each contract in the Milestone via real GUI actions (`Click`, `Type`, `Shortcut`, `Move`), save PNG screenshots to `debug_output/mini-cad-5packs-qa/m<N>/`, visually inspect every PNG via `read_file`, and confirm `PASS` before moving to `M<N+1>`.
