# Phase 2-3 Feature Roadmap — Master Plan

> **For agentic workers:** Each feature below has its own detailed implementation plan. Execute them in order using superpowers:subagent-driven-development or superpowers:executing-plans.

**Goal:** Add 6 major feature groups to smart-cut-quote-tauri to reach competitive parity with commercial sheet metal quoting software.

**Architecture:** Tauri desktop app (React 19 + MUI 7 + Zustand 5 frontend, Rust + SQLite backend). Each feature extends the existing repository pattern, adds new DB migrations, new service files, and new UI components.

**Tech Stack:** React 19, TypeScript 5.8, MUI 7, Zustand 5, Tauri 2.9, SQLite, jsPDF 3, Recharts 3.4, xlsx (new), nodemailer (new)

---

## Phase 2: Core Improvements (4-6 weeks)

| # | Feature | Plan File | Effort | Dependencies |
|---|---------|-----------|--------|--------------|
| 1 | Enhanced Reporting & Excel Export | `2026-03-25-enhanced-reporting.md` | 2-3 weeks | None |
| 2 | Quote Template Customization | `2026-03-25-quote-templates.md` | 2-3 weeks | None |
| 3 | Remnant Tracking & Nesting | `2026-03-25-remnant-tracking.md` | 4-5 weeks | None |

## Phase 3: Competitive Features (6-10 weeks)

| # | Feature | Plan File | Effort | Dependencies |
|---|---------|-----------|--------|--------------|
| 4 | Customer Self-Service Portal | `2026-03-25-customer-portal.md` | 10-12 weeks | Web app (existing) |
| 5 | Order → Production Tracking | `2026-03-25-production-tracking.md` | 8-10 weeks | None |
| 6 | Supplementary Features | `2026-03-25-supplementary-features.md` | 3-4 weeks | #2 (email needs templates) |

## Recommended Execution Order

```
Week 1-2:  [1] Enhanced Reporting (quick win, data-driven decisions)
Week 2-4:  [6] Supplementary Features (small wins: email, weight, cutting time, expiry)
Week 3-5:  [2] Quote Templates (professional output)
Week 5-9:  [3] Remnant Tracking (cost savings)
Week 8-16: [5] Production Tracking (operational)
Week 10+:  [4] Customer Portal (biggest effort, biggest payoff)
```

## Shared Infrastructure

All features share:
- **Database**: SQLite via `@tauri-apps/plugin-sql`, migrations in `src-tauri/migrations/`
- **Repository pattern**: `src/services/database/{feature}Repository.ts`
- **i18n**: Keys in `src/i18n/locales/{en,vi}.ts`
- **State**: Zustand stores in `src/stores/`
- **Types**: `src/types/` and `src/services/database/types.ts`
