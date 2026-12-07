/**
 * Task Repository
 * CRUD operations for tasks (quote follow-up reminders and workshop tasks)
 */

import { query, execute } from './connection';
import type { QuoteTaskType } from '../types/quote';

export type TaskType = QuoteTaskType;
export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';

export type TaskCategory =
  | 'auto_quote'
  | 'call'
  | 'material'
  | 'delivery'
  | 'payment'
  | 'machine'
  | 'other';

/** Standard B2B sheet-metal workshop follow-up window before marking a sent quote overdue */
export const AUTO_TASK_OVERDUE_HOURS = 24;
export const AUTO_TASK_OVERDUE_MS = AUTO_TASK_OVERDUE_HOURS * 60 * 60 * 1000;

export interface Task {
  id: string;
  type: TaskType;
  title: string;
  description?: string;
  priority: TaskPriority;
  status: TaskStatus;
  taskCategory: TaskCategory;
  dueAt?: string;
  snoozedUntil?: Date;
  quoteId?: string;
  quoteName?: string;
  clientName?: string;
  clientPhone?: string;
  quoteTotal?: number;
  createdAt: Date;
  completedAt?: Date;
}

// Database row type
interface TaskRow {
  id: string;
  type: string;
  title: string;
  description: string | null;
  priority: string;
  status: string;
  task_category?: string | null;
  due_at?: string | null;
  snoozed_until?: string | null;
  quote_id: string | null;
  quote_name: string | null;
  client_name: string | null;
  client_phone?: string | null;
  quote_total?: number | null;
  created_at: string;
  completed_at: string | null;
}

// Input type for creating tasks
export interface CreateTaskInput {
  type: TaskType;
  title: string;
  description?: string;
  priority: TaskPriority;
  taskCategory?: TaskCategory;
  dueAt?: string | null;
  quoteId?: string;
  quoteName?: string;
  clientName?: string;
  clientPhone?: string;
  quoteTotal?: number;
}

// Input type for updating tasks
export interface UpdateTaskInput {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
  taskCategory?: TaskCategory;
  dueAt?: string | null;
  snoozedUntil?: string | null;
  quoteId?: string | null;
  quoteName?: string | null;
  clientName?: string | null;
  clientPhone?: string | null;
  quoteTotal?: number | null;
}

const VALID_CATEGORIES = new Set<TaskCategory>([
  'auto_quote',
  'call',
  'material',
  'delivery',
  'payment',
  'machine',
  'other',
]);

/**
 * Parse SQLite UTC datetime strings (`YYYY-MM-DD HH:MM:SS`) explicitly as UTC (`Z`),
 * avoiding the 7-hour local-time shift in UTC+7 timezones.
 */
export function parseSqliteUtcDate(raw: string | null | undefined): Date | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;

  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(trimmed)) {
    return new Date(`${trimmed.replace(' ', 'T')}Z`);
  }
  return new Date(trimmed);
}

/**
 * Format a Date as local calendar `YYYY-MM-DD`.
 */
export function formatLocalYmd(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Offset local calendar date by `offsetDays` and return `YYYY-MM-DD`.
 */
export function addLocalDaysYmd(offsetDays: number, base: Date = new Date()): string {
  const next = new Date(base.getFullYear(), base.getMonth(), base.getDate() + offsetDays);
  return formatLocalYmd(next);
}

/**
 * Determine whether a task is currently overdue.
 * - Completed/cancelled tasks are never overdue.
 * - `auto` quote follow-up tasks become overdue 24h after creation unless snoozed into the future.
 * - `custom` tasks with a `YYYY-MM-DD` `dueAt` become overdue once the local date passes `dueAt`.
 */
export function isTaskOverdue(task: Task, now: Date = new Date()): boolean {
  if (task.status !== 'pending' && task.status !== 'in_progress') {
    return false;
  }

  if (task.snoozedUntil && task.snoozedUntil.getTime() > now.getTime()) {
    return false;
  }

  if (task.type === 'auto') {
    if (task.snoozedUntil) {
      return now.getTime() >= task.snoozedUntil.getTime();
    }
    return now.getTime() - task.createdAt.getTime() >= AUTO_TASK_OVERDUE_MS;
  }

  if (task.dueAt && /^\d{4}-\d{2}-\d{2}$/.test(task.dueAt)) {
    return task.dueAt < formatLocalYmd(now);
  }

  return false;
}

/**
 * Determine whether a pending task is due today (and not already overdue).
 */
export function isTaskDueToday(task: Task, now: Date = new Date()): boolean {
  if (task.status !== 'pending' && task.status !== 'in_progress') {
    return false;
  }
  if (!task.dueAt || !/^\d{4}-\d{2}-\d{2}$/.test(task.dueAt)) {
    return false;
  }
  return task.dueAt === formatLocalYmd(now);
}

function normalizeCategory(raw: string | null | undefined, type: string): TaskCategory {
  if (raw && VALID_CATEGORIES.has(raw as TaskCategory)) {
    return raw as TaskCategory;
  }
  return type === 'auto' ? 'auto_quote' : 'other';
}

/**
 * Transform database row to Task object
 */
function rowToTask(row: TaskRow): Task {
  return {
    id: row.id,
    type: row.type as TaskType,
    title: row.title,
    description: row.description || undefined,
    priority: row.priority as TaskPriority,
    status: row.status as TaskStatus,
    taskCategory: normalizeCategory(row.task_category, row.type),
    dueAt: row.due_at || undefined,
    snoozedUntil: parseSqliteUtcDate(row.snoozed_until),
    quoteId: row.quote_id || undefined,
    quoteName: row.quote_name || undefined,
    clientName: row.client_name || undefined,
    clientPhone: row.client_phone || undefined,
    quoteTotal: typeof row.quote_total === 'number' ? row.quote_total : undefined,
    createdAt: parseSqliteUtcDate(row.created_at) ?? new Date(),
    completedAt: parseSqliteUtcDate(row.completed_at),
  };
}

/**
 * Create a new task
 */
export async function createTask(input: CreateTaskInput): Promise<Task> {
  const taskId = `task_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`;
  const category: TaskCategory =
    input.taskCategory ?? (input.type === 'auto' ? 'auto_quote' : 'other');

  const sql = `
    INSERT INTO tasks (
      id, type, title, description, priority, status,
      task_category, due_at,
      quote_id, quote_name, client_name, client_phone, quote_total
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

  const params = [
    taskId,
    input.type,
    input.title,
    input.description || null,
    input.priority,
    'pending',
    category,
    input.dueAt || null,
    input.quoteId || null,
    input.quoteName || null,
    input.clientName || null,
    input.clientPhone || null,
    typeof input.quoteTotal === 'number' ? input.quoteTotal : null,
  ];

  await execute(sql, params);

  const task = await getTaskById(taskId);
  if (!task) {
    throw new Error('Failed to create task');
  }

  return task;
}

/**
 * Get task by ID
 */
export async function getTaskById(taskId: string): Promise<Task | null> {
  const sql = `SELECT * FROM tasks WHERE id = ?`;
  const result = await query<TaskRow>(sql, [taskId]);

  if (result.length === 0) {
    return null;
  }

  return rowToTask(result[0]);
}

/**
 * Get all pending tasks (ordered by priority and created date)
 */
export async function getAllTasks(): Promise<Task[]> {
  const sql = `
    SELECT * FROM tasks
    WHERE status = 'pending'
    ORDER BY
      CASE priority
        WHEN 'high' THEN 1
        WHEN 'medium' THEN 2
        WHEN 'low' THEN 3
      END,
      created_at DESC
  `;

  const result = await query<TaskRow>(sql, []);
  return result.map(rowToTask);
}

/**
 * Get all pending tasks
 */
export async function getPendingTasks(): Promise<Task[]> {
  return getAllTasks();
}

/**
 * Get recently completed tasks (default: last 7 days) so completed history is preserved
 */
export async function getCompletedTasksRecent(days: number = 7): Promise<Task[]> {
  const safeDays = Math.max(1, Math.floor(days));
  const sql = `
    SELECT * FROM tasks
    WHERE status = 'completed'
      AND (
        completed_at IS NULL
        OR datetime(completed_at) >= datetime('now', '-' || ? || ' days')
      )
    ORDER BY COALESCE(completed_at, created_at) DESC
    LIMIT 50
  `;

  const result = await query<TaskRow>(sql, [safeDays]);
  return result.map(rowToTask);
}

/**
 * Get auto tasks that are overdue (created >= 24 hours ago and not actively snoozed)
 */
export async function getOverdueAutoTasks(): Promise<Task[]> {
  const sql = `
    SELECT * FROM tasks
    WHERE type = 'auto'
      AND status = 'pending'
      AND datetime(created_at) <= datetime('now', '-24 hours')
      AND (snoozed_until IS NULL OR datetime(snoozed_until) <= datetime('now'))
    ORDER BY created_at ASC
  `;

  const result = await query<TaskRow>(sql, []);
  return result.map(rowToTask);
}

/**
 * Get tasks by quote ID
 */
export async function getTasksByQuoteId(quoteId: string): Promise<Task[]> {
  const sql = `SELECT * FROM tasks WHERE quote_id = ?`;
  const result = await query<TaskRow>(sql, [quoteId]);
  return result.map(rowToTask);
}

/**
 * Update a task
 */
export async function updateTask(taskId: string, updates: UpdateTaskInput): Promise<Task> {
  const setClauses: string[] = [];
  const params: unknown[] = [];

  if (updates.title !== undefined) {
    setClauses.push('title = ?');
    params.push(updates.title);
  }

  if (updates.description !== undefined) {
    setClauses.push('description = ?');
    params.push(updates.description || null);
  }

  if (updates.priority !== undefined) {
    setClauses.push('priority = ?');
    params.push(updates.priority);
  }

  if (updates.status !== undefined) {
    setClauses.push('status = ?');
    params.push(updates.status);
  }

  if (updates.taskCategory !== undefined) {
    setClauses.push('task_category = ?');
    params.push(updates.taskCategory);
  }

  if (updates.dueAt !== undefined) {
    setClauses.push('due_at = ?');
    params.push(updates.dueAt || null);
  }

  if (updates.snoozedUntil !== undefined) {
    setClauses.push('snoozed_until = ?');
    params.push(updates.snoozedUntil || null);
  }

  if (updates.quoteId !== undefined) {
    setClauses.push('quote_id = ?');
    params.push(updates.quoteId || null);
  }

  if (updates.quoteName !== undefined) {
    setClauses.push('quote_name = ?');
    params.push(updates.quoteName || null);
  }

  if (updates.clientName !== undefined) {
    setClauses.push('client_name = ?');
    params.push(updates.clientName || null);
  }

  if (updates.clientPhone !== undefined) {
    setClauses.push('client_phone = ?');
    params.push(updates.clientPhone || null);
  }

  if (updates.quoteTotal !== undefined) {
    setClauses.push('quote_total = ?');
    params.push(typeof updates.quoteTotal === 'number' ? updates.quoteTotal : null);
  }

  if (setClauses.length === 0) {
    throw new Error('No updates provided');
  }

  params.push(taskId);

  const sql = `UPDATE tasks SET ${setClauses.join(', ')} WHERE id = ?`;
  await execute(sql, params);

  const task = await getTaskById(taskId);
  if (!task) {
    throw new Error('Task not found after update');
  }

  return task;
}

/**
 * Mark a task completed non-destructively (preserves row in `completed` history)
 */
export async function completeTask(taskId: string): Promise<Task> {
  await execute(
    `UPDATE tasks SET status = 'completed', completed_at = datetime('now') WHERE id = ?`,
    [taskId],
  );
  const task = await getTaskById(taskId);
  if (!task) {
    throw new Error('Task not found after completion');
  }
  return task;
}

/**
 * Reopen a completed task back to `pending` (for 1-click Undo or history restore)
 */
export async function reopenTask(taskId: string): Promise<Task> {
  await execute(
    `UPDATE tasks SET status = 'pending', completed_at = NULL WHERE id = ?`,
    [taskId],
  );
  const task = await getTaskById(taskId);
  if (!task) {
    throw new Error('Task not found after reopen');
  }
  return task;
}

/**
 * Snooze an auto quote follow-up task by `hours` (default: 24h) after contacting customer
 */
export async function snoozeAutoTask(taskId: string, hours: number = 24): Promise<Task> {
  const safeHours = Math.max(1, Math.floor(hours));
  await execute(
    `UPDATE tasks
     SET snoozed_until = datetime('now', '+' || ? || ' hours'),
         priority = 'medium'
     WHERE id = ?`,
    [safeHours, taskId],
  );
  const task = await getTaskById(taskId);
  if (!task) {
    throw new Error('Task not found after snooze');
  }
  return task;
}

/**
 * Delete a task permanently
 */
export async function deleteTask(taskId: string): Promise<void> {
  const sql = `DELETE FROM tasks WHERE id = ?`;
  await execute(sql, [taskId]);
}

/**
 * Delete all tasks for a specific quote
 */
export async function deleteTasksByQuoteId(quoteId: string): Promise<void> {
  const sql = `DELETE FROM tasks WHERE quote_id = ?`;
  await execute(sql, [quoteId]);
}

/**
 * Create auto task when quote status = 'sent'
 */
export async function createAutoTaskForQuote(
  quoteId: string,
  quoteName: string,
  clientName: string,
  options?: { clientPhone?: string; quoteTotal?: number },
): Promise<Task> {
  const existing = await getTasksByQuoteId(quoteId);
  const autoTask = existing.find((t) => t.type === 'auto');

  if (autoTask) {
    // If previously completed/snoozed and quote was re-sent, ensure pending & refreshed metadata
    if (
      autoTask.status !== 'pending' ||
      (options?.clientPhone && !autoTask.clientPhone) ||
      (typeof options?.quoteTotal === 'number' && autoTask.quoteTotal === undefined)
    ) {
      return updateTask(autoTask.id, {
        status: 'pending',
        snoozedUntil: null,
        clientPhone: options?.clientPhone ?? autoTask.clientPhone ?? null,
        quoteTotal: options?.quoteTotal ?? autoTask.quoteTotal ?? null,
      });
    }
    return autoTask;
  }

  return createTask({
    type: 'auto',
    taskCategory: 'auto_quote',
    title: `Liên hệ ${clientName} xác nhận báo giá ${quoteName}`,
    priority: 'high',
    quoteId,
    quoteName,
    clientName,
    clientPhone: options?.clientPhone,
    quoteTotal: options?.quoteTotal,
  });
}

/**
 * Delete auto task when quote status changes from 'sent'
 */
export async function deleteAutoTaskForQuote(quoteId: string): Promise<void> {
  const sql = `DELETE FROM tasks WHERE quote_id = ? AND type = 'auto'`;
  await execute(sql, [quoteId]);
}

export default {
  AUTO_TASK_OVERDUE_HOURS,
  AUTO_TASK_OVERDUE_MS,
  parseSqliteUtcDate,
  formatLocalYmd,
  addLocalDaysYmd,
  isTaskOverdue,
  isTaskDueToday,
  createTask,
  getTaskById,
  getAllTasks,
  getPendingTasks,
  getCompletedTasksRecent,
  getOverdueAutoTasks,
  getTasksByQuoteId,
  updateTask,
  completeTask,
  reopenTask,
  snoozeAutoTask,
  deleteTask,
  deleteTasksByQuoteId,
  createAutoTaskForQuote,
  deleteAutoTaskForQuote,
};
