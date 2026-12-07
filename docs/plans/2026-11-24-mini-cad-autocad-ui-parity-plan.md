# SmartCut MiniCAD 2D — AutoCAD 2026 UI Parity Plan (Continuous Computer-Use Closed-Loop)

- **Date:** `2026-11-24`
- **Scope Boundary (STRICT):** **ONLY MiniCAD (`/cad`)** inside `smart-cut-quote/src/pages/MiniCad.tsx`, `MiniCad.css`, and `smart-cut-quote/src/components/mini-cad/`. **Zero modifications** to main SmartCut application shell (`Dashboard`, `/upload`, `/library`, `/nesting`, `/summary`, license bar, main sidebar).
- **Reference Authority:** `docs/references/mini-cad-ui-parity-2026/` (`105` official Autodesk AutoCAD 2026 CloudHelp HTML + PNG files, SHA-256 verified in `MANIFEST-UI-PARITY.json`) + `docs/references/autocad-2026-ui-survey/` (`145` images) + existing 5-pack archives (`575` files).
- **Execution Model:** Continuous closed-loop verification — after EVERY single UI group is implemented, immediately verify `npx tsc --noEmit`, focused Vitest suites, and live `SmartCut` MiniCAD (`/cad` via Vite HMR) using `windows-desktop-use` (`brand-windows-desktop`), comparing captured live PNG side-by-side against official AutoCAD 2026 screenshots and fixing mismatches on the spot before advancing.
- **Invariant:** Zero file deletions; preserve all `83 / 83` Vitest suites (`998+` tests) and all SmartCut quote/CNC `[CUT]` / `[NON-CUT]` / `[ETCH-MARK]` workflows. Do not fabricate `APPROVED` entries in `docs/APPROVALS.md`.

---

## Target AutoCAD 2026 Visual Design System (Dark Theme)

Derived directly from official Autodesk AutoCAD 2026 dark-theme captures (`GUID-0892D401-B2EA-498F-9769-83BAD7C5A42A.png`, `GUID-749E25D9-E147-4E25-A6C5-EF169462C3C5.png`, `GUID-BC2B0D51-F326-4C98-8F7D-F7FC10F817A2.png`, `GUID-607B9DBF-39BC-4F01-9ACE-93B3EE4E22CB.png`, `GUID-E8C3B5C7-365C-4616-B112-D08B60C73B55.png`):

- **Title / QAT / File Tabs Strip:** `#1C2229` (dark slate chrome, `28–32px` compact height)
- **Ribbon Tab Strip:** `#232A33` (`24px`), active tab `#333E4C` seamlessly joined to Ribbon Body
- **Single-Row Ribbon Body:** `#333E4C` (`~84–92px` fixed compact height — **NO multi-row wrapping**), panel separators `#465363`, subtle centered panel labels (`Draw ▾`, `Modify ▾`, `Annotation ▾`, `Layers ▾`, `Block ▾`, `Properties`, `Utilities`)
- **Primary Accent (AutoCAD Selection / Active Toggle Blue):** `#3A7FD5` / `#4A9EFF` (`#2B5B94` pressed fill, `#5AA7FF` border)
- **Drawing Canvas:** `#1E242C` / `#212830` occupying **≥ 68–75% of window height** (up from ~35% before upgrade)
- **Floating / Sleek Docked Command Bar:** `#28303A` chrome, crisp `1`-row prompt + input (`32px`) with collapsible history & quick-help toggle (eliminating 120px cheat-sheet clutter)
- **Status Bar:** `#28303A` (`26px`), left coords + model badge, right compact icon toggles (`GRID`, `SNAP`, `ORTHO`, `POLAR ▾`, `OTRACK`, `OSNAP ▾`, `DYN`, `⚙`) with zero right-edge overflow
- **Vector CAD Iconography (`CadIcons.tsx`):** Crisp `16px` / `24px` custom SVG drafting icons (cyan/white geometric strokes + blue grip squares, matching AutoCAD 2026 dark icon language) replacing raw Unicode/emoji glyphs.

---

## Closed-Loop Execution Waves (22 Tracked Checklist Items)

| Group | Checklist IDs | UI Components & Files | AutoCAD 2026 Visual References | Immediate Computer Use Check |
| :--- | :--- | :--- | :--- | :--- |
| **Group 1 — Shell, QAT, Single-Row Tabbed Ribbon, SVG Icons & Flyouts** | `UI-01`..`UI-06` | `CadIcons.tsx` (new), `CadRibbon.tsx` (new), `CadTabs.tsx`, `MiniCad.tsx`, `MiniCad.css` | `GUID-0892D401` (Full AutoCAD UI), `GUID-607B9DBF` (Draw), `GUID-E8C3B5C7` (Modify), `GUID-749E25D9` (Properties Panel) | Capture live `Home`, `Draw ▾` flyouts, `Modify ▾` flyouts, `Annotate` tab, `Blocks & Output` tab; verify Canvas height ≥ 68%, crisp SVG icons, zero clipping |
| **Group 2 — Command Bar, Dynamic HUD (`F12`) & Status Bar Tray** | `UI-07`..`UI-09` | `MiniCad.tsx`, `DynamicHud.tsx`, `MiniCad.css` | `GUID-0892D401` (Command & Status Bar), `ABOUT-DYNAMIC-INPUT.htm` | Capture live idle + active `LINE` command prompt + `F12` Dynamic HUD + full Status Bar icons with zero right-edge clipping |
| **Group 3 — Properties Palette, Layer Properties Manager & Contextual Tool Panels** | `UI-10`..`UI-13` | `GeneralProperties.tsx`, `LayerManager.tsx`, `AdvancedPropertiesPanel.tsx`, `ModifyPanel.tsx`, `TransformPanel.tsx`, `CurvePanel.tsx`, `PatternDrawPanel.tsx`, `AnnotationPanel.tsx`, `InquiryOverlayPanel.tsx`, `MiniCad.css` | `GUID-749E25D9` (Properties), `GUID-8DFB9596` (Layer Properties Manager), `GUID-7E9061F0` (Hatch), `GUID-E3993425` (Array) | Capture Properties Palette (with selected entity + ACI color swatch + linetype preview), Layer Properties Manager table (💡/❄️/🔒), and live Contextual Panel (`Fillet`/`Array`/`Hatch`/`Measure`) |
| **Group 4 — AutoCAD Dialogs Batch A (Precision, Cleanup, Quick Select, ACI Color & Linetype)** | `UI-14`..`UI-17` | `SnapSettingsDialog.tsx`, `OverkillDialog.tsx`, `QuickSelectModal.tsx`, `AciColorLinetypeModal.tsx`, `MiniCad.css` | `GUID-6D425580` (Drafting Settings OSNAP), `GUID-F71A62BC` (Overkill), `GUID-FEAC7DE2` (Quick Select), `GUID-8046027B` (Select Color ACI 256), `GUID-3A4205D1` (Linetype Manager) | Open each dialog via live Computer Use clicks, capture PNG, compare side-by-side vs AutoCAD PNG, fix any layout/spacing/visual mismatch immediately |
| **Group 5 — AutoCAD Dialogs Batch B (Block/Insert, Purge/Units, Plot, File Inventory & Close)** | `UI-18`..`UI-22` | `BlockDialog.tsx`, `PurgeUnitsModal.tsx`, `PlotModal.tsx`, `CadFileDialogs.tsx`, `CadCloseDialog.tsx`, `MiniCad.css` | `GUID-AB222436` (Block Definition), `GUID-BC2B0D51` (Blocks Palette), `GUID-72DF43D0` (Purge), `GUID-69DBBE37` (Drawing Units), `GUID-A45065DB` (Plot - Model) | Open Block, Insert, Purge, Units, Plot live via Computer Use, capture PNG, compare side-by-side vs AutoCAD PNG, verify vector sheet preview & zero clipping |
| **Group 6 — End-to-End Interactive Parity + Full Regression Gate** | All `UI-01`..`UI-22` | Full suite + live drawing + quote bridge check | All refs | Draw bracket (`REC` + `CIRCLE` + `FILLET` + `DIM` + `HATCH` + `Kiểm tra part`), run full `tsc --noEmit`, `npx vitest run` (`83/83`), `npm run build:no-obfuscate` |
