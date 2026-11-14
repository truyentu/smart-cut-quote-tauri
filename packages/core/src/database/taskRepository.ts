/**
 * Task Repository
 * CRUD operations for tasks (quote reminders and custom tasks)
 */

import { query, execute } from './connection';
import type { QuoteTaskType } from '../types/quote';

// Local Task shape used by this DB-backed repository.
// Not to be confused with the richer `Task` in types/task.ts which is used by
// the in-memory task management UI.
export type TaskType = QuoteTaskType;
export type TaskPriority = 'low' | 'medium' | 'high';
export type TaskStatus = 'pending' | 'in_progress' | 'completed' | 'cancelled';

export interface Task {
  id: string;
  type: TaskType;
  title: string;
  description?: string;
  priority: TaskPriority;
  status: TaskStatus;
  quoteId?: string;
  quoteName?: string;
  clientName?: string;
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
  quote_id: string | null;
  quote_name: string | null;
  client_name: string | null;
  created_at: string;
  completed_at: string | null;
}

// Input type for creating tasks
export interface CreateTaskInput {
  type: TaskType;
  title: string;
  description?: string;
  priority: TaskPriority;
  quoteId?: string;
  quoteName?: string;
  clientName?: string;
}

// Input type for updating tasks
export interface UpdateTaskInput {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  status?: TaskStatus;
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
    quoteId: row.quote_id || undefined,
    quoteName: row.quote_name || undefined,
    clientName: row.client_name || undefined,
    createdAt: new Date(row.created_at),
    completedAt: row.completed_at ? new Date(row.completed_at) : undefined,
  };
}

/**
 * Create a new task
 */
export async function createTask(input: CreateTaskInput): Promise<Task> {
  const taskId = `task_${Date.now()}_${Math.random().toString(36).substring(7)}`;

  const sql = `
    INSERT INTO tasks (
      id, type, title, description, priority, status,
      quote_id, quote_name, client_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `;

  const params = [
    taskId,
    input.type,
    input.title,
    input.description || null,
    input.priority,
    'pending',
    input.quoteId || null,
    input.quoteName || null,
    input.clientName || null,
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
 * Get all tasks (ordered by priority and created date)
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
 * Get auto tasks that are overdue (created > 1 hour ago)
 */
export async function getOverdueAutoTasks(): Promise<Task[]> {
  const sql = `
    SELECT * FROM tasks
    WHERE type = 'auto'
      AND status = 'pending'
      AND datetime(created_at) < datetime('now', '-1 hour')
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
  const params: any[] = [];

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
 * Delete a task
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
export async function createAutoTaskForQuote(quoteId: string, quoteName: string, clientName: string): Promise<Task> {
  // Check if auto task already exists for this quote
  const existing = await getTasksByQuoteId(quoteId);
  const autoTask = existing.find(t => t.type === 'auto');

  if (autoTask) {
    return autoTask; // Already exists
  }

  return createTask({
    type: 'auto',
    title: `Liên hệ với ${clientName} để xác nhận đơn hàng ${quoteName}`,
    priority: 'high',
    quoteId,
    quoteName,
    clientName,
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
  createTask,
  getTaskById,
  getAllTasks,
  getPendingTasks,
  getOverdueAutoTasks,
  getTasksByQuoteId,
  updateTask,
  deleteTask,
  deleteTasksByQuoteId,
  createAutoTaskForQuote,
  deleteAutoTaskForQuote,
};
