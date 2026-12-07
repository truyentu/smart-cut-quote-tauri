# SmartCut Quote — Unified Light Theme Plan (MiniCAD + Photo-to-CAD)

> **For agentic workers:** REQUIRED SUB-SKILL: Use `subagent-driven-development` or parallel swarm execution with strict disjoint file ownership.

**Goal:** Unify MiniCAD (`/cad`) and Photo-to-CAD (`PhotoToCadModal`, `PhotoQueueStrip`, `PhotoOverlayCanvas`, `PhotoToCadButton`) with SmartCut Quote's canonical Light/White UI theme (`#ffffff` / `#f8f9fa` surfaces, `#e0e0e0` / `#cbd5e1` borders, `#1976d2` primary blue, high-contrast blueprint lines on white drawing sheets), while providing a compact **`Nền Sáng / Nền Tối`** canvas background toggle in both workspaces.

**Architecture:**
1. **Pure Display-Layer Theme Unification (Zero Data-Model Mutation):**
   - Preserve stored entity/layer hex invariants (`#a4e7c2` scratch default in `partDocument.ts`, `#ffffff` ACI-7 in `dxfDocument.ts` / `photoCadMiniCadBridge.ts`) 100% untouched in storage.
   - Map light-canvas display strokes purely at render time in `CadEntityView.tsx` (`appearance: 'light' | 'dark'`, default `'light'`) and `PhotoOverlayCanvas.tsx` (`canvasTheme: 'light' | 'dark'`, default `'light'`).
2. **Canonical SmartCut Quote Light Palette:**
   - Primary Accent: `#1976d2` (hover `#1565c0`, active chip/tool fill `#e3f2fd`, active text `#0d47a1`).
   - Primary Surfaces: `#ffffff` (cards, active tabs, dialogs, inputs, light drawing sheet).
   - Secondary Chrome Surfaces: `#f8f9fa` / `#f4f6f9` (header/ribbon shell, sidebars, queue strip, inspector backdrop, status bar), `#eef2f6` (hover surface & photo underlay surround).
   - Borders & Grid: `#e0e0e0` / `#cbd5e1` (UI dividers/inputs), `#e2e8f0` (light canvas grid).
   - Typography: `#1e293b` / `#0f172a` (primary), `#475569` / `#64748b` (secondary/labels).
3. **Responsive Portrait Safety (`1080 × 1920` Display):**
   - Keep all ribbons, canvas toolbars, and status trays responsive (`flexWrap` / compact chips) with zero horizontal clipping at `<= 1080 px` width.

---

### Task 1: MiniCAD Light Theme & Canvas Sáng/Tối Toggle (`@cv-fitter`)

**Files (Exclusive Ownership):**
- Modify: `smart-cut-quote/src/pages/MiniCad.css`
- Modify: `smart-cut-quote/src/pages/MiniCad.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/MiniCadCanvas.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/CadEntityView.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/AnnotationPanel.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/DynamicHud.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/InquiryOverlayPanel.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/PatternDrawPanel.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/LayerManager.tsx`
- Modify: `smart-cut-quote/src/components/mini-cad/OverkillDialog.tsx`
- Create: `smart-cut-quote/src/components/mini-cad/__tests__/miniCadLightTheme.test.tsx`

**Key Steps:**
1. Audit existing tests in `src/components/mini-cad/` for any Konva `stroke` hex assertions before changing Konva preview strokes.
2. Convert `MiniCad.css` root variables and all hardcoded dark rules (`.mini-cad`, `.acad-top-chrome`, `.acad-ribbon-*`, `.acad-flyout`, `.acad-file-tabs`, `.cad-rail`, `.acad-command-bar`, `.acad-status-bar`, `.acad-properties-palette`, `.acad-layer-palette`, `.cad-modify-panel`, `.cad-dialog`, OSNAP/QSelect/ACI/Block/Purge/Plot modals) to SmartCut Light Theme (`color-scheme: light`). Add `.cad-canvas.is-dark` overrides for canvas HUD overlays (`.cad-view-label`, `.cad-axis`, `.cad-empty`, `.cad-snap-label`) when the user switches the canvas sheet to dark mode.
3. Add `canvasTheme: 'light' | 'dark'` state in `MiniCad.tsx` (default `'light'`, persisted in `localStorage` under `'smartcut.minicad.canvasTheme'`) with a compact toggle button (`aria-label="Toggle canvas background theme"`, label `Nền Sáng` / `Nền Tối`) in `.acad-status-tray`.
4. Update `MiniCadCanvas.tsx` (`canvasTheme?: 'light' | 'dark'`, default `'light'`) and `CadEntityView.tsx` (`appearance?: 'light' | 'dark'`, default `'light'`):
   - Light canvas: `#ffffff` background, `#e2e8f0` grid, crisp `#0f172a` for white/black ACI-7 entities, `#1565c0` SmartCut blueprint blue for `#a4e7c2` default entities, high-contrast amber/sky guides (preserving any exact hexes required by existing unit tests).
   - Dark canvas: `#101820` background, `#21313e` grid, existing dark strokes.
5. Clean up hardcoded dark inline styles in `AnnotationPanel.tsx`, `DynamicHud.tsx`, `InquiryOverlayPanel.tsx`, `PatternDrawPanel.tsx`, `LayerManager.tsx`, and `OverkillDialog.tsx`.
6. Add focused unit tests in `miniCadLightTheme.test.tsx` verifying default light canvas, `Nền Sáng / Nền Tối` toggle persistence, and display-only color mapping without mutating stored `entity.color`.

---

### Task 2: Photo-to-CAD Light Theme & Canvas Sáng/Tối Toggle (`@app-ui`)

**Files (Exclusive Ownership):**
- Modify: `smart-cut-quote/src/features/photo-to-cad/components/PhotoToCadButton.tsx`
- Modify: `smart-cut-quote/src/features/photo-to-cad/components/PhotoToCadModal.tsx`
- Modify: `smart-cut-quote/src/features/photo-to-cad/components/PhotoQueueStrip.tsx`
- Modify: `smart-cut-quote/src/features/photo-to-cad/components/PhotoOverlayCanvas.tsx`
- Modify: `smart-cut-quote/src/features/photo-to-cad/__tests__/photoOverlayClickRegression.test.tsx`

**Key Steps:**
1. Update `PhotoToCadButton.tsx` from pink `color="secondary"` to SmartCut primary blue (`color="primary"`, `variant="outlined"`).
2. Convert `PhotoToCadModal.tsx` Dialog Paper, Header, Inspector sections (`1. TỶ LỆ & HIỆU CHUẨN`, `2. CHUẨN HÓA CƠ KHÍ (PLANEGCS)`, `3. KẾT QUẢ ĐO & BÁO GIÁ`), metric cards, hole/fillet tables, inputs, selects, alerts, and Footer to SmartCut Light Theme (`#ffffff` cards/inputs/paper, `#f8f9fa` header/inspector/footer surfaces, `#e0e0e0`/`#cbd5e1` borders, `#1e293b` primary text, `#64748b` muted labels, `#1976d2` primary blue, `#2e7d32` / `#16a34a` success CTA).
3. Convert `PhotoQueueStrip.tsx` to `#f8f9fa` sidebar with `#ffffff` item cards, `#1976d2` active border + `#e3f2fd` active surface, and crisp light-mode status badges.
4. Convert `PhotoOverlayCanvas.tsx` toolbar & bottom telemetry bar to light `#f8f9fa` / `#ffffff` surfaces, default `canvasTheme` to `'light'` (persisted in `localStorage` `'smartcut.photocad.canvasTheme'`), and add a compact **`Nền Sáng` / `Nền Tối`** chip on the canvas toolbar:
   - Light canvas (`'light'`): `#f8fafc` / `#ffffff` sheet with `#e2e8f0` grid (`#eef2f6` neutral backdrop around photo in overlay mode); in `Bản vẽ 2D sạch` (`cad-clean`) mode, render high-contrast `#1565c0` outer contour, `#0284c7` circles, `#c026d3` slots, `#0f172a` / `#ffffff` crisp `[DIM]` pills; in `Ảnh gốc + Viền CAD` (`overlay`) mode, keep high-visibility `#10b981` / `#00e5ff` luminous CAD strokes + dark-translucent pill backdrops over dark metal photos so contours pop on both dark steel and bright paper!
   - Dark canvas (`'dark'`): `#0b0f16` sheet + `#161e2b` grid.
5. Preserve all React 19 safety invariants (`getSourceImage` ref getter, zero `Uint8ClampedArray` in state/props, synchronous pan math, `<PhotoCadModalErrorBoundary>`). Add test coverage in `photoOverlayClickRegression.test.tsx` for the `Nền Sáng / Nền Tối` toggle.

---

### Task 3: Full Verification & Live Computer Use Sign-Off (`@verifier` + Coordinator)

1. Run `npx tsc --noEmit` (`exit 0`), `npx vitest run` (all suites `PASS`), and `npm run build` (`exit 0`) without stopping live Vite HMR `:1420` or desktop `smart-cut-quote.exe`.
2. Verify live Tauri desktop window via Windows Computer Use (`Screenshot` + `Click` + `read_file` visual inspection) across `/upload`, `PhotoToCadModal` (both `Ảnh gốc + Viền CAD` and `Bản vẽ 2D sạch`), and `/cad` MiniCAD (Light default + `Nền Sáng / Nền Tối` toggle), then release desktop control (`ControlStatus(release=true)`).
