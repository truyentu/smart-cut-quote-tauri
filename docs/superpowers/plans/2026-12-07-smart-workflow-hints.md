# Smart Hover Tooltips & Context-Aware Workflow Hints Implementation Plan

> **For agentic workers:** Execute task-by-task in order, verifying with Vitest and `tsc --noEmit` after completion.

**Goal:** Add ergonomic hover tooltips explaining button actions across SmartCut's main 4-step quoting workflow and dynamic context-aware "Next Step" guidance on primary navigation (Sidebar + Stepper), controlled by a Settings toggle that defaults to ON.

**Architecture:** Store `showWorkflowHints` (default `true`) in a lightweight Zustand store (`uiPreferencesStore.ts`) backed by `localStorage`. Centralize all bilingual VI/EN button copy and pure context-aware workflow hint resolution in `src/data/workflowHints.ts`. Render tooltips through a single `<SmartHintTooltip>` wrapper (`enterDelay=450ms`, `disableTouchListener`, icon-only `fallbackTitle` support when disabled) wired into Layout, Settings, the 4 quoting pages, Dashboard, and Mini CAD quote-bridge buttons only.

**Tech Stack:** React 19, TypeScript, MUI v7 (`Tooltip`, `Switch`), Zustand v5, Vitest + React Testing Library.

---

### Task 1: Store & Pure Workflow Hint Engine
**Files:**
- Create: `smart-cut-quote/src/stores/uiPreferencesStore.ts`
- Create: `smart-cut-quote/src/data/workflowHints.ts`
- Create: `smart-cut-quote/src/data/__tests__/workflowHints.test.ts`

- [ ] Create `useUiPreferencesStore` reading/writing `smartcut_show_workflow_hints_v1` (default `true`, safe `try/catch`).
- [ ] Create `ACTION_HINTS` catalog (VI/EN) and `resolveWorkflowNavHint(navId, progress, lang)` + `computeQuoteWorkflowProgress(...)`.

### Task 2: `<SmartHintTooltip>` Component & Settings Switch
**Files:**
- Create: `smart-cut-quote/src/components/Common/SmartHintTooltip.tsx`
- Modify: `smart-cut-quote/src/components/Settings/CompanyTab.tsx`
- Create: `smart-cut-quote/src/components/Common/__tests__/SmartHintTooltip.test.tsx`

- [ ] Build `<SmartHintTooltip>` supporting `hintId`, `workflowNavId`, `fallbackTitle`, `wrapDisabled`, `placement`, `enterDelay=450`, `disableTouchListener`.
- [ ] Add `"Gợi ý thao tác & hướng dẫn quy trình"` Switch (`data-testid="settings-workflow-hints-switch"`) inside `CompanyTab.tsx` right above the Auto-Crash card.

### Task 3: Layout Integration (`Sidebar`, `Stepper`, `Header`)
**Files:**
- Modify: `smart-cut-quote/src/components/Layout/Sidebar.tsx`
- Modify: `smart-cut-quote/src/components/Layout/Stepper.tsx`
- Modify: `smart-cut-quote/src/components/Layout/Header.tsx`

- [ ] Wire `workflowNavId` onto all 7 Sidebar items (preserving `fallbackTitle={expandedDrawer ? undefined : item.label}` when collapsed).
- [ ] Wire `workflowNavId` onto all 4 desktop Stepper items (`nav.upload`, `nav.library`, `nav.nesting`, `nav.summary`).
- [ ] Wire `<SmartHintTooltip>` onto Header Feedback, Account, and Desktop Account buttons.

### Task 4: Workflow Pages Part 1 (`Dashboard`, `FileUpload`, `PartLibrary`)
**Files:**
- Modify: `smart-cut-quote/src/pages/Dashboard.tsx`
- Modify: `smart-cut-quote/src/pages/FileUpload.tsx`
- Modify: `smart-cut-quote/src/pages/PartLibrary.tsx`

- [ ] Wrap key action buttons in `Dashboard`, `FileUpload`, and `PartLibrary` with `<SmartHintTooltip>` (`wrapDisabled` where buttons can be disabled).

### Task 5: Workflow Pages Part 2 (`Nesting`, `Summary`, `MiniCad` bridge buttons only)
**Files:**
- Modify: `smart-cut-quote/src/pages/Nesting.tsx`
- Modify: `smart-cut-quote/src/pages/Summary.tsx`
- Modify: `smart-cut-quote/src/pages/MiniCad.tsx`

- [ ] Wrap key controls/buttons in `Nesting` and `Summary` with `<SmartHintTooltip>`.
- [ ] In `MiniCad.tsx`, wrap ONLY quote-bridge & file-export controls (`Save DXF`, `Save DXF As`, `Export DXF copy`, `Export Forgiving DXF+`, `Back to Quote`, `Review Part / Changes`) without altering any AutoCAD drawing/modify tool tooltips in `CadRibbon`.

### Task 6: Automated Tests & Final Verification
- [ ] Run `npx vitest run src/data/__tests__/workflowHints.test.ts src/components/Common/__tests__/SmartHintTooltip.test.tsx`.
- [ ] Run regression suites (`webSaasUiGate.test.tsx`, `webGuestModeFlow.test.tsx`, `webPhoneTrialFlow.test.tsx`).
- [ ] Run `npx tsc --noEmit` and `npm run build:web:plain`.
