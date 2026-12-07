# Porsche Editorial Showroom Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Inline execution authorized under `brand-global.md` following user approval (`"duyệt"`). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Transform `marketing-web` into a high-impact, minimal-copy **Porsche Editorial Showroom** (`Stuttgart Precision Monochrome`) while preserving all 5 bilingual workflow videos (`.mp4`/`.webm` + `.vtt`), Before/After slider, 2-slider ROI calculator, 3-tier pricing, `.exe`/`.msi` downloads, and Zalo QR conversion tools.

**Architecture:** Replace grid-heavy datasheet borders and multi-color accents with pure Gallery White (`#FFFFFF`), Obsidian Black (`#08090B`), Frosted Glass (`backdrop-blur`), rounded-3xl showroom cards (`911 / Taycan` style), a full-bleed motion video Hero, and an Obsidian closing stage (`ROI + Pricing + FAQ + Zalo QR + Scroll Up`).

**Tech Stack:** React 18, TypeScript, Vite 7 SSG (`dist/index.html` & `dist/en/index.html`), Tailwind CSS 3, Vitest, Edge CDP QA.

---

### Task 1: Theme Tokens, Fonts & Glassmorphism Utilities
- [x] Modify `marketing-web/tailwind.config.cjs`, `marketing-web/index.html`, and `marketing-web/src/styles.css` to add `obsidian` & `stone` palettes, `Plus Jakarta Sans` + `Be Vietnam Pro`, `.porsche-wordmark`, `.glass-pill`, `.glass-cta`, and `.obsidian-range`.

### Task 2: Concise Showroom Copy & Interactive Components
- [x] Update `marketing-web/src/data/translations.ts` with ultra-concise Porsche-style copy (headlines ending in `.`, 8-word showroom card captions, preserved test/SEO invariants).
- [x] Update `InteractiveWalkthrough.tsx` (rounded-3xl Obsidian studio + `externalModuleIdx` jump support from Showroom cards), `BeforeAfterSlider.tsx` (pure gallery white rounded-3xl frame), `RoiCalculator.tsx` (Obsidian dark glass 2-slider card), `ConversionModals.tsx` (monochrome luxury modals), and `App.tsx` (Porsche header + slide-over menu drawer + Cinema Video Hero + 3 Spotlight tiles + 6 Showroom cards + Obsidian closing stage + `↑ Scroll up` footer).

### Task 3: Automated Gate & Live Chrome Computer Use Verification
- [x] Run `npm run typecheck && npm test && npm run build && node ..\debug_output\marketing-web-qa\verify-phase3-videos.mjs` (`exit 0`).
- [x] Switch to `SmartCut — KamiraIndustries` tab in Google Chrome (`http://127.0.0.1:4173`), reload, inspect all stages visually via `Screenshot` + `read_file`, update `docs/PROJECT_STATUS.md`, and call `ControlStatus(release=true)`.
