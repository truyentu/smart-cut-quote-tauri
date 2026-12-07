# Plan: Dashboard Tasks & Reminders v2 (Workshop UX Upgrade)

**Date:** 2026-12-03  
**Approved Mockup:** `smartcut_tasks_mockup.html` (v2 UI/UX Optimized)

## 1. Objectives
1. **Fix Critical Timezone & Overdue Bugs:**
   - Parse SQLite UTC `datetime('now')` (`YYYY-MM-DD HH:MM:SS`) as UTC (`Z`) instead of local time so tasks created in Vietnam (`UTC+7`) show `"Vừa xong"` rather than `"7 giờ trước"`.
   - Change `AUTO` quote follow-up overdue threshold from `1 hour` to **`24 hours`** (`AUTO_TASK_OVERDUE_HOURS = 24`) and support **24-hour Snooze (`⏰ Hẹn mai`)**.
2. **Non-Destructive Task Completion & History:**
   - Completing a custom task updates `status = 'completed'` (with `completed_at = datetime('now')`) instead of deleting the database row or showing a blocking `window.confirm()` popup.
   - Add **`Cần làm` / `Đã xong`** tabs (7-day recent completed view) + instant **Undo (`Hoàn tác`)** banner.
3. **Fast Workshop Entry & Space-Saving Dashboard Layout:**
   - **Auto-slim 1-line bar** when `0` pending tasks exist, plus **manual `Thu gọn ▴` toggle** and **`MAX_VISIBLE = 4` cap** (`Xem thêm N công việc khác ▾`) so `Tất cả báo giá` always remains visible above the fold.
   - **2-Second Inline Quick-Add Bar** (`📞 Gọi khách ▾` cycle + `Enter` submit) directly inside the widget.
   - **2-Line F-Pattern Task Rows** with 1-tap circular checkbox, category badge, linked quote chip, formatted quote value, and 1-click Copy Phone chip.
   - **Symmetrical 3×2 Add/Edit Modal** with 6 workshop categories (`call`, `material`, `delivery`, `payment`, `machine`, `other`), 1-tap due-date chips + custom date picker, 1-tap priority buttons, and optional Quote linking.

## 2. Files Changed
- `smart-cut-quote/src-tauri/migrations/014_tasks_v3_workshop_ux.sql` (Migration `version: 9` — adds `task_category`, `due_at`, `snoozed_until`, `client_phone`, `quote_total` non-destructively and backfills existing `auto` tasks).
- `smart-cut-quote/src-tauri/src/lib.rs` & `smart-cut-quote/src/platform/web/WebSqliteDatabase.ts` (register Migration v9).
- `packages/core/src/database/fixTasksTable.ts` (make safe no-op once `type` column exists; never clobber v3 columns).
- `packages/core/src/database/taskRepository.ts`, `packages/core/src/database/taskMigrationHelper.ts`, `packages/core/src/database/quoteRepository.ts`, `packages/core/src/database/index.ts`.
- `smart-cut-quote/src/i18n/locales/en.ts` & `vi.ts`.
- `smart-cut-quote/src/components/Tasks/TaskList.tsx`, `TaskCard.tsx`, `AddTaskDialog.tsx`, and `smart-cut-quote/src/pages/Dashboard.tsx`.
- `smart-cut-quote/src/__tests__/dashboardTasksV2.test.tsx` (Vitest coverage for UTC parsing, 24h overdue + snooze, non-destructive complete + undo, inline quick-add, slim empty bar, and 3×2 modal).
