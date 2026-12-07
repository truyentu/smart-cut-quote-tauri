# STEP Inspector Light Engineering Studio Viewports & Toolbar EN Localization

**Date:** 2026-12-02  
**Status:** Approved by User — Implementing  
**Scope:** `StepThreeGlbViewer.tsx`, `glbSceneBuilder.ts`, `StepFlatPattern2DViewer.tsx`, `NewPartButton.tsx`, `PhotoToCadButton.tsx`, and unit tests.

---

## 1. Context & Design Goal

During live Web SaaS walkthrough of `.STEP` Assembly unfolding on `https://smartcut-app.pages.dev`, the two CAD viewports inside `StepAssemblyInspectorModal` (`3D Folded` and `2D Flat Pattern`) used dark navy (`#0f172a`) backgrounds while the surrounding application (`Dashboard`, `PartLibrary`, `Nesting`, `Summary`, `MiniCAD` Light Theme, and Workshop `Job Sheet PDF` Bending Instruction Cards) uses a clean light engineering theme (`#ffffff` / `#f8fafc`). Additionally, two upload toolbar buttons (`NewPartButton` and `PhotoToCadButton`) still rendered hardcoded Vietnamese text when the UI language was set to `EN`.

Per approved UI/UX Option 2 (**100% Light Engineering Studio** — no dark-mode toggle):
- Unify both 3D and 2D viewports into a crisp daylight CAD studio palette aligned 1:1 with `MiniCAD` Light Theme and the Workshop PDF Bending Cards.
- Localize `NewPartButton` and `PhotoToCadButton` via `useI18n`.

---

## 2. Visual & Technical Specification

### 2.1 3D Folded Viewport (`StepThreeGlbViewer.tsx` + `glbSceneBuilder.ts`)
- **Studio Backdrop:** CSS vertical studio gradient `linear-gradient(180deg, #f8fafc 0%, #e9eff6 100%)` with `border: 1px solid #cbd5e1` and `WebGLRenderer({ antialias: true, alpha: true })` (`setClearColor(0x000000, 0)`).
- **Daylight Studio Rig & Edge Creases:**
  - `HemisphereLight('#ffffff', '#94a3b8', 0.92)` + directional `keyLight` (`#ffffff`, `1.15`) + cool-slate `rimLight` (`#cbd5e1`, `0.55`) so brushed sheet faces (`#aebbd0`) retain clear 3D plane separation against `#f8fafc`.
  - `creaseLineMat`: `#334155` (`opacity: 0.72`) for crisp 18° feature creases and silhouettes.
  - Preserve PBR material hex contracts (`baseMat` `#aebbd0`, `bendMat` `#f59e0b` / `#aebbd0`, `formingMat` `#3b82f6`, `ripMat` `#f43f5e`).
- **Frosted White Glass HUD & Legend:** `rgba(255, 255, 255, 0.92)` chips/controls with `1px solid #cbd5e1` borders and high-contrast slate/amber/crimson/blue legend typography.

### 2.2 2D Flat Pattern Viewport (`StepFlatPattern2DViewer.tsx`)
- **Drafting Sheet Backdrop:** `#f8fafc` with subtle radial dot grid (`radial-gradient(#cbd5e1 0.85px, transparent 0.85px)` at `16px × 16px`) and `border: 1px solid #cbd5e1`.
- **Even-Odd Sheet Metal Body Fill (`data-testid="step-2d-sheet-fill"`):**
  - Collect closed `Layer 0` `LWPOLYLINE`/`POLYLINE` loops and `CIRCLE` arcs into a background `<path fill="#e8eef5" fillRule="evenodd" stroke="none" />` rendered beneath stroke primitives so solid metal reads as `#e8eef5` and inner holes punch out to `#f8fafc` white.
- **High-Contrast Light Adaptive Stroke Palette (UI Display Only — Exported `.DXF` Unchanged):**
  - `Layer 0 (Cut)`: `#0f172a`
  - `BEND_UP` / `IV_BEND`: `#d97706`
  - `BEND_DOWN` / `IV_BEND_DOWN`: `#15803d`
  - `BEND_NOTE`: `#0284c7` (with `#f8fafc` `paintOrder="stroke"` halo for legibility)
  - `COUNTERSINK_MARK`: `#db2777`
  - `FORMING_MARK`: `#2563eb`
- **Frosted White HUD & Emerald Dimensions Chip:** `#ecfdf5` fill, `#047857` text, `#6ee7b7` border.

### 2.3 Toolbar `EN` / `VI` Localization
- `NewPartButton.tsx`: `language === 'vi' ? 'Vẽ part mới' : 'Draw New Part'`
- `PhotoToCadButton.tsx`: `language === 'vi' ? 'Từ ảnh chụp' : 'From Photo'`
