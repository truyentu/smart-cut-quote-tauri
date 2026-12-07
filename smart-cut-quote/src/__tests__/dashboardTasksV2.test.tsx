import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MemoryRouter } from 'react-router-dom';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useI18n } from '../i18n';
import {
  resetPlatformForTests,
  setAppPlatformForTests,
  setPlatformModeForTests,
  setWebCloudSyncManagerForTests,
} from '../platform';
import { createWebPlatform } from '../platform/web/WebPlatform';
import { setResponsiveWidthOverrideForTests } from '../hooks/useResponsiveLayout';
import {
  addLocalDaysYmd,
  completeTask,
  createAutoTaskForQuote,
  createTask,
  execute,
  formatLocalYmd,
  getAllTasks,
  getCompletedTasksRecent,
  getOverdueAutoTasks,
  isTaskOverdue,
  parseSqliteUtcDate,
  reopenTask,
  snoozeAutoTask,
} from '@smart-cut/core/database';
import {
  fixTasksTableSchema,
  resetTasksSchemaVerifyCacheForTest,
} from '@smart-cut/core/database/fixTasksTable';
import TaskList from '../components/Tasks/TaskList';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const sqlWasmPath = path.resolve(testDir, '../../public/wasm/sql-wasm.wasm');

async function bootFreshWebDb() {
  resetPlatformForTests();
  resetTasksSchemaVerifyCacheForTest();
  setPlatformModeForTests('web');
  const platform = await createWebPlatform({
    disableIndexedDb: true,
    locateSqlWasm: () => sqlWasmPath,
    syncDebounceMs: 5000,
    skipAutoSessionInit: true,
  });
  setAppPlatformForTests(platform);
  return platform;
}

describe('Dashboard Tasks & Reminders v2 (Workshop UX, UTC Fix, 24h Snooze, Non-Destructive Complete)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    useI18n.getState().setLanguage('vi');
    setResponsiveWidthOverrideForTests(1440);
  });

  afterEach(() => {
    cleanup();
    setResponsiveWidthOverrideForTests(null);
    setWebCloudSyncManagerForTests(null);
    resetPlatformForTests();
    setPlatformModeForTests(null);
    localStorage.clear();
  });

  it('parses SQLite UTC timestamps accurately, enforces 24h AUTO overdue threshold, supports 24h snooze, and preserves v3 columns across fixTasksTableSchema', async () => {
    await bootFreshWebDb();

    // 1. SQLite UTC string without timezone offset must parse as exact UTC instant
    const parsedUtc = parseSqliteUtcDate('2026-12-02 16:30:00');
    expect(parsedUtc?.toISOString()).toBe('2026-12-02T16:30:00.000Z');

    // 2. Seed a quote + auto task and verify <24h is NOT overdue (fixing old 1h bug)
    await execute(
      `INSERT INTO clients (id, company_name, phone) VALUES ('c1', 'Cơ khí Hòa Bình', '0908.123.456')`,
      [],
    );
    await execute(
      `INSERT INTO quotes (id, quote_number, client_id, status, subtotal, total, data)
       VALUES ('q1', 'BG-2026-018', 'c1', 'sent', 40000000, 42500000, '{}')`,
      [],
    );

    const autoTask = await createAutoTaskForQuote('q1', 'BG-2026-018', 'Cơ khí Hòa Bình', {
      clientPhone: '0908.123.456',
      quoteTotal: 42500000,
    });
    expect(autoTask.taskCategory).toBe('auto_quote');
    expect(autoTask.clientPhone).toBe('0908.123.456');
    expect(autoTask.quoteTotal).toBe(42500000);

    // 2 hours after creation -> still NOT overdue under 24h B2B rule
    const twoHoursLater = new Date(autoTask.createdAt.getTime() + 2 * 60 * 60 * 1000);
    expect(isTaskOverdue(autoTask, twoHoursLater)).toBe(false);

    // Backdate created_at in DB to 26 hours ago -> now overdue in both JS & SQL
    await execute(
      `UPDATE tasks SET created_at = datetime('now', '-26 hours') WHERE id = ?`,
      [autoTask.id],
    );
    const overdueBeforeSnooze = await getOverdueAutoTasks();
    expect(overdueBeforeSnooze.map((t) => t.id)).toContain(autoTask.id);
    expect(isTaskOverdue(overdueBeforeSnooze[0])).toBe(true);

    // 3. Snooze +24h clears overdue status immediately
    const snoozed = await snoozeAutoTask(autoTask.id, 24);
    expect(isTaskOverdue(snoozed)).toBe(false);
    const overdueAfterSnooze = await getOverdueAutoTasks();
    expect(overdueAfterSnooze).toHaveLength(0);

    // 4. Running fixTasksTableSchema() must NOT drop v3 columns or wipe task_category
    resetTasksSchemaVerifyCacheForTest();
    await fixTasksTableSchema();
    const pending = await getAllTasks();
    expect(pending[0]?.taskCategory).toBe('auto_quote');
    expect(pending[0]?.clientPhone).toBe('0908.123.456');

    // 5. Non-destructive complete + reopen preserves row in completed history
    const custom = await createTask({
      type: 'custom',
      title: 'Nhập 10 tấm Thép A36 3mm',
      priority: 'high',
      taskCategory: 'material',
      dueAt: formatLocalYmd(),
    });
    await completeTask(custom.id);
    expect((await getAllTasks()).find((t) => t.id === custom.id)).toBeUndefined();
    const recentDone = await getCompletedTasksRecent(7);
    expect(recentDone.map((t) => t.id)).toContain(custom.id);

    await reopenTask(custom.id);
    expect((await getAllTasks()).map((t) => t.id)).toContain(custom.id);
  }, 15_000);

  it('renders slim 1-line bar when 0 tasks exist, supports 3x2 modal creation, 2-second Quick-Add, and 1-tap complete with Undo (no confirm popup)', async () => {
    await bootFreshWebDb();
    const confirmSpy = vi.spyOn(window, 'confirm');

    render(
      <MemoryRouter>
        <TaskList />
      </MemoryRouter>,
    );

    // 1. Slim empty bar renders when 0 pending tasks exist
    const slimBar = await screen.findByTestId('tasks-slim-bar');
    expect(slimBar.textContent).toContain('Không có nhắc việc tồn đọng hôm nay');

    // 2. Open modal from slim bar and verify all 6 symmetrical workshop categories exist (including payment)
    fireEvent.click(screen.getByTestId('tasks-slim-add-btn'));
    expect(await screen.findByTestId('modal-cat-payment')).toBeTruthy();
    expect(screen.getByTestId('modal-cat-call')).toBeTruthy();
    expect(screen.getByTestId('modal-cat-material')).toBeTruthy();
    expect(screen.getByTestId('modal-cat-delivery')).toBeTruthy();
    expect(screen.getByTestId('modal-cat-machine')).toBeTruthy();
    expect(screen.getByTestId('modal-cat-other')).toBeTruthy();

    fireEvent.click(screen.getByTestId('modal-cat-payment'));
    fireEvent.click(screen.getByTestId('modal-due-tomorrow'));
    fireEvent.click(screen.getByTestId('modal-prio-high'));
    fireEvent.change(screen.getByTestId('modal-task-title-input'), {
      target: { value: 'Thu 50% cọc đơn Xưởng Anh Hùng' },
    });
    fireEvent.click(screen.getByTestId('modal-save-task-btn'));

    // Workbench expands automatically with the newly created task
    await waitFor(() => {
      expect(screen.getByTestId('tasks-expanded-workbench')).toBeTruthy();
    });
    expect(screen.getByText('Thu 50% cọc đơn Xưởng Anh Hùng')).toBeTruthy();

    // 3. Inline 2-second Quick-Add dropdown lets user pick category directly and adds task on Enter/submit
    const catDropdownBtn = screen.getByTestId('tasks-quick-cat-cycle-btn');
    expect(catDropdownBtn.textContent).toContain('Gọi khách');
    fireEvent.click(catDropdownBtn);
    const materialOption = await screen.findByTestId('tasks-quick-cat-option-material');
    fireEvent.click(materialOption);
    await waitFor(() => {
      expect(screen.getByTestId('tasks-quick-cat-cycle-btn').textContent).toContain('Vật tư');
    });

    const quickInput = screen.getByTestId('tasks-quick-add-input');
    fireEvent.change(quickInput, {
      target: { value: 'Đặt thêm 15 tấm inox 304 dày 2mm' },
    });
    fireEvent.submit(screen.getByTestId('tasks-quick-add-form'));

    await waitFor(() => {
      expect(screen.getByText('Đặt thêm 15 tấm inox 304 dày 2mm')).toBeTruthy();
    });
    const afterQuickAdd = await getAllTasks();
    const createdQuick = afterQuickAdd.find((t) =>
      t.title.includes('Đặt thêm 15 tấm inox 304 dày 2mm'),
    );
    expect(createdQuick?.taskCategory).toBe('material');

    // 4. 1-tap complete does NOT call window.confirm, moves task to Đã xong, and Undo restores it
    const allPending = await getAllTasks();
    const targetTask = allPending.find((t) =>
      t.title.includes('Thu 50% cọc đơn Xưởng Anh Hùng'),
    )!;
    fireEvent.click(screen.getByTestId(`task-toggle-${targetTask.id}`));

    await waitFor(() => {
      expect(screen.queryByText('Thu 50% cọc đơn Xưởng Anh Hùng')).toBeNull();
    });
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(screen.getByTestId('tasks-tab-completed').textContent).toContain('(1)');

    // Click Undo in feedback banner -> task returns to Cần làm
    fireEvent.click(screen.getByTestId('tasks-undo-btn'));
    await waitFor(() => {
      expect(screen.getByText('Thu 50% cọc đơn Xưởng Anh Hùng')).toBeTruthy();
    });
  }, 15_000);

  it('caps visible rows to 4 with Show More toggle, supports manual collapse, and snoozes overdue AUTO tasks in UI', async () => {
    await bootFreshWebDb();

    await execute(
      `INSERT INTO clients (id, company_name, phone) VALUES ('c2', 'Nội thất Inox Anh Minh', '0987.654.321')`,
      [],
    );
    await execute(
      `INSERT INTO quotes (id, quote_number, client_id, status, subtotal, total, data)
       VALUES ('q2', 'BG-2026-099', 'c2', 'sent', 25000000, 27800000, '{}')`,
      [],
    );
    const auto = await createAutoTaskForQuote('q2', 'BG-2026-099', 'Nội thất Inox Anh Minh', {
      clientPhone: '0987.654.321',
      quoteTotal: 27800000,
    });
    await execute(
      `UPDATE tasks SET created_at = datetime('now', '-30 hours') WHERE id = ?`,
      [auto.id],
    );

    // Add 5 custom tasks => total 6 pending tasks (> MAX_VISIBLE_DEFAULT = 4)
    for (let i = 1; i <= 5; i++) {
      await createTask({
        type: 'custom',
        title: `Công việc xưởng số ${i}`,
        priority: 'medium',
        taskCategory: 'material',
        dueAt: addLocalDaysYmd(1),
      });
    }

    render(
      <MemoryRouter>
        <TaskList />
      </MemoryRouter>,
    );

    await screen.findByTestId('tasks-expanded-workbench');

    // Overdue KPI badge + capped 4 rows + Show 2 more button
    expect(screen.getByTestId('tasks-kpi-overdue').textContent).toContain('1');
    const showMoreBtn = screen.getByTestId('tasks-toggle-show-all-btn');
    expect(showMoreBtn.textContent).toContain('2');

    // Snooze button on overdue AUTO task clears overdue KPI and moves it below active tasks;
    // expanding "Show more" reveals its updated snoozed badge
    expect(screen.getByTestId(`task-due-badge-${auto.id}`).textContent).toContain(
      'Quá 24h chưa chốt',
    );
    fireEvent.click(screen.getByTestId(`task-snooze-${auto.id}`));
    await waitFor(() => {
      expect(screen.queryByTestId('tasks-kpi-overdue')).toBeNull();
    });
    fireEvent.click(screen.getByTestId('tasks-toggle-show-all-btn'));
    expect(screen.getByTestId(`task-due-badge-${auto.id}`).textContent).toContain(
      'Hẹn gọi lại ngày mai',
    );

    // Manual collapse shrinks widget into 1-line summary bar even with 6 pending tasks
    fireEvent.click(screen.getByTestId('tasks-collapse-btn'));
    const slimSummary = await screen.findByTestId('tasks-slim-bar');
    expect(slimSummary.textContent).toContain('6 việc cần làm');

    // Expand back
    fireEvent.click(screen.getByTestId('tasks-expand-btn'));
    expect(await screen.findByTestId('tasks-expanded-workbench')).toBeTruthy();
  }, 15_000);
});
