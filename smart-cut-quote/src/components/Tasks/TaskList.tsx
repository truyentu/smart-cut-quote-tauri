/**
 * TaskList Component (v2 — Compact Workshop Workbench, 2-Second Quick-Add,
 * Auto-Slim Empty Bar, Non-Destructive Completion + Undo, Max-Height Cap)
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Menu,
  MenuItem,
  Paper,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import { useNavigate } from 'react-router-dom';

import TaskCard from './TaskCard';
import AddTaskDialog, { type SaveWorkshopTaskPayload } from './AddTaskDialog';
import {
  FILTER_BAR_CATEGORIES,
  QUICK_ADD_CYCLE_CATEGORIES,
  WORKSHOP_CATEGORY_MAP,
} from './workshopTaskMeta';
import {
  getAllTasks,
  getCompletedTasksRecent,
  createTask,
  updateTask,
  completeTask,
  reopenTask,
  snoozeAutoTask,
  deleteTask,
  formatLocalYmd,
  isTaskDueToday,
  isTaskOverdue,
  type Task,
  type TaskCategory,
} from '@smart-cut/core/database/taskRepository';
import {
  populateAutoTasksForSentQuotes,
  cleanupOrphanedAutoTasks,
} from '../../services/database/taskMigrationHelper';
import { fixTasksTableSchema } from '../../services/database/fixTasksTable';
import { useQuoteStore } from '../../stores/quoteStore';
import { useI18n } from '../../i18n';

const MAX_VISIBLE_DEFAULT = 4;
const COLLAPSE_STORAGE_KEY = 'scq_tasks_widget_collapsed';

interface UndoState {
  message: string;
  undo?: () => Promise<void>;
}

export default function TaskList({ readOnly = false }: { readOnly?: boolean } = {}) {
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const navigate = useNavigate();
  const loadQuoteForEditing = useQuoteStore((state) => state.loadQuoteForEditing);

  const [pendingTasks, setPendingTasks] = useState<Task[]>([]);
  const [completedTasks, setCompletedTasks] = useState<Task[]>([]);
  const [initialLoading, setInitialLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Workbench UI state
  const [activeTab, setActiveTab] = useState<'pending' | 'completed'>('pending');
  const [filterCat, setFilterCat] = useState<'all' | TaskCategory>('all');
  const [showAllRows, setShowAllRows] = useState(false);
  const [manuallyCollapsed, setManuallyCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSE_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  // 2-Second Inline Quick-Add state
  const [quickCatKey, setQuickCatKey] = useState<TaskCategory>('call');
  const [quickCatMenuAnchor, setQuickCatMenuAnchor] = useState<HTMLElement | null>(null);
  const quickInputRef = useRef<HTMLInputElement | null>(null);
  const [quickTitle, setQuickTitle] = useState('');

  // Modal & Toast Undo state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [feedback, setFeedback] = useState<UndoState | null>(null);

  const toggleManualCollapse = (next: boolean) => {
    setManuallyCollapsed(next);
    try {
      if (next) {
        localStorage.setItem(COLLAPSE_STORAGE_KEY, '1');
      } else {
        localStorage.removeItem(COLLAPSE_STORAGE_KEY);
      }
    } catch {
      // Ignore storage errors
    }
  };

  const loadTasks = useCallback(async (showSpinner = false) => {
    try {
      if (showSpinner) setInitialLoading(true);
      setError(null);
      const [pending, completed] = await Promise.all([
        getAllTasks(),
        getCompletedTasksRecent(7),
      ]);
      setPendingTasks(pending);
      setCompletedTasks(completed);
    } catch (err: any) {
      setError(err?.message || t.tasks.errorLoadTasks);
    } finally {
      if (showSpinner) setInitialLoading(false);
    }
  }, [t.tasks.errorLoadTasks]);

  useEffect(() => {
    let active = true;

    const initializeTasks = async () => {
      if (!readOnly) {
        try {
          await fixTasksTableSchema();
          await cleanupOrphanedAutoTasks();
          await populateAutoTasksForSentQuotes();
        } catch {
          // Schema & auto-task sync best-effort
        }
      }
      if (active) {
        await loadTasks(true);
      }
    };

    void initializeTasks();

    const interval = setInterval(() => {
      void loadTasks(false);
    }, 30_000);

    const handleQuoteStatusChange = () => {
      void loadTasks(false);
    };

    window.addEventListener('quote-status-changed', handleQuoteStatusChange);

    return () => {
      active = false;
      clearInterval(interval);
      window.removeEventListener('quote-status-changed', handleQuoteStatusChange);
    };
  }, [loadTasks, readOnly]);

  // Urgency KPIs across pending tasks
  const overdueCount = useMemo(
    () => pendingTasks.filter((item) => isTaskOverdue(item)).length,
    [pendingTasks],
  );
  const dueTodayCount = useMemo(
    () => pendingTasks.filter((item) => !isTaskOverdue(item) && isTaskDueToday(item)).length,
    [pendingTasks],
  );

  const activePool = activeTab === 'pending' ? pendingTasks : completedTasks;

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: activePool.length };
    for (const item of activePool) {
      counts[item.taskCategory] = (counts[item.taskCategory] || 0) + 1;
    }
    return counts;
  }, [activePool]);

  const sortedFilteredTasks = useMemo(() => {
    const now = new Date();
    return activePool
      .filter((item) => filterCat === 'all' || item.taskCategory === filterCat)
      .sort((a, b) => {
        if (activeTab === 'completed') {
          const aTime = (a.completedAt || a.createdAt).getTime();
          const bTime = (b.completedAt || b.createdAt).getTime();
          return bTime - aTime;
        }
        const aOverdue = isTaskOverdue(a, now);
        const bOverdue = isTaskOverdue(b, now);
        if (aOverdue !== bOverdue) return aOverdue ? -1 : 1;

        const priorityOrder = { high: 1, medium: 2, low: 3 };
        const pDiff = (priorityOrder[a.priority] || 2) - (priorityOrder[b.priority] || 2);
        if (pDiff !== 0) return pDiff;

        return b.createdAt.getTime() - a.createdAt.getTime();
      });
  }, [activePool, filterCat, activeTab]);

  const visibleTasks = useMemo(
    () =>
      showAllRows
        ? sortedFilteredTasks
        : sortedFilteredTasks.slice(0, MAX_VISIBLE_DEFAULT),
    [showAllRows, sortedFilteredTasks],
  );

  const quickCatMeta = WORKSHOP_CATEGORY_MAP[quickCatKey] || WORKSHOP_CATEGORY_MAP.call;

  // Handlers
  const handleQuickAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    const trimmed = quickTitle.trim();
    if (!trimmed) return;

    try {
      const created = await createTask({
        type: 'custom',
        title: trimmed,
        priority: 'medium',
        taskCategory: quickCatKey,
        dueAt: formatLocalYmd(),
      });
      setQuickTitle('');
      setActiveTab('pending');
      setFilterCat('all');
      setFeedback({
        message: isVi
          ? `+ Đã thêm nhanh nhắc việc "${created.title}"`
          : `+ Added reminder "${created.title}"`,
        undo: async () => {
          await deleteTask(created.id);
          await loadTasks(false);
        },
      });
      await loadTasks(false);
    } catch (err: any) {
      setError(err?.message || t.tasks.errorCreateTask);
    }
  };

  const handleSaveModal = async (payload: SaveWorkshopTaskPayload) => {
    try {
      if (editingTask) {
        await updateTask(editingTask.id, {
          title: payload.title,
          description: payload.description ?? '',
          priority: payload.priority,
          taskCategory: payload.taskCategory,
          dueAt: payload.dueAt,
          quoteId: payload.quoteId,
          quoteName: payload.quoteName,
          clientName: payload.clientName,
          quoteTotal: payload.quoteTotal,
        });
      } else {
        await createTask({
          type: 'custom',
          title: payload.title,
          description: payload.description,
          priority: payload.priority,
          taskCategory: payload.taskCategory,
          dueAt: payload.dueAt,
          quoteId: payload.quoteId || undefined,
          quoteName: payload.quoteName || undefined,
          clientName: payload.clientName || undefined,
          quoteTotal: typeof payload.quoteTotal === 'number' ? payload.quoteTotal : undefined,
        });
        setActiveTab('pending');
      }
      toggleManualCollapse(false);
      setDialogOpen(false);
      setEditingTask(null);
      await loadTasks(false);
    } catch (err: any) {
      setError(err?.message || t.tasks.errorUpdateTask);
    }
  };

  const handleToggleComplete = async (task: Task) => {
    if (readOnly) return;
    try {
      if (task.status === 'pending') {
        await completeTask(task.id);
        setFeedback({
          message: isVi
            ? `✓ Đã hoàn thành "${task.title}" (đã lưu vào tab Đã xong)`
            : `✓ Completed "${task.title}" (saved to Done tab)`,
          undo: async () => {
            await reopenTask(task.id);
            await loadTasks(false);
          },
        });
      } else {
        await reopenTask(task.id);
        setFeedback({
          message: isVi
            ? `↺ Đã khôi phục "${task.title}" về Cần làm`
            : `↺ Restored "${task.title}" to Pending`,
        });
      }
      await loadTasks(false);
    } catch (err: any) {
      setError(err?.message || t.tasks.errorCompleteTask);
    }
  };

  const handleSnoozeAutoTask = async (task: Task) => {
    if (readOnly) return;
    try {
      const prevPriority = task.priority;
      const prevSnoozed = task.snoozedUntil ? task.snoozedUntil.toISOString() : null;
      await snoozeAutoTask(task.id, 24);
      setFeedback({
        message: isVi
          ? `⏰ Đã dời lịch nhắc gọi báo giá ${task.quoteName || ''} sang ngày mai (+24h)`
          : `⏰ Snoozed follow-up ${task.quoteName || ''} for 24h`,
        undo: async () => {
          await updateTask(task.id, {
            snoozedUntil: prevSnoozed,
            priority: prevPriority,
          });
          await loadTasks(false);
        },
      });
      await loadTasks(false);
    } catch (err: any) {
      setError(err?.message || t.tasks.errorUpdateTask);
    }
  };

  const handleDeleteFromModal = async (task: Task) => {
    try {
      await deleteTask(task.id);
      setDialogOpen(false);
      setEditingTask(null);
      setFeedback({
        message: isVi ? `🗑 Đã xóa công việc "${task.title}"` : `🗑 Deleted "${task.title}"`,
        undo: async () => {
          await createTask({
            type: 'custom',
            title: task.title,
            description: task.description,
            priority: task.priority,
            taskCategory: task.taskCategory,
            dueAt: task.dueAt || null,
            quoteId: task.quoteId,
            quoteName: task.quoteName,
            clientName: task.clientName,
            clientPhone: task.clientPhone,
            quoteTotal: task.quoteTotal,
          });
          await loadTasks(false);
        },
      });
      await loadTasks(false);
    } catch (err: any) {
      setError(err?.message || 'Failed to delete task');
    }
  };

  const handleOpenQuote = async (quoteId: string) => {
    try {
      await loadQuoteForEditing(quoteId);
      navigate(readOnly ? '/summary' : '/client');
    } catch (err: any) {
      setError(err?.message || 'Failed to open quote');
    }
  };

  const handleOpenAddModal = () => {
    if (readOnly) return;
    setEditingTask(null);
    setDialogOpen(true);
  };

  const isAutoSlimEmpty =
    !initialLoading && pendingTasks.length === 0 && activeTab === 'pending';
  const showSlimBar = isAutoSlimEmpty || (!initialLoading && manuallyCollapsed);

  return (
    <Box data-testid="dashboard-tasks-widget">
      {error && (
        <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 1.5 }}>
          {error}
        </Alert>
      )}

      <Paper
        elevation={0}
        sx={{
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: 2.5,
          overflow: 'hidden',
        }}
      >
        {initialLoading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 2.5 }}>
            <CircularProgress size={22} />
          </Box>
        ) : showSlimBar ? (
          /* ==================== STATE A: 1-LINE SLIM BAR ==================== */
          <Box
            data-testid="tasks-slim-bar"
            sx={{
              px: 2,
              py: 1.15,
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 1.5,
              backgroundColor: 'background.paper',
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
              {pendingTasks.length === 0 ? (
                <>
                  <Box
                    component="span"
                    sx={{
                      width: 22,
                      height: 22,
                      borderRadius: '50%',
                      backgroundColor: 'rgba(22, 163, 74, 0.14)',
                      color: '#16a34a',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '0.75rem',
                      fontWeight: 800,
                    }}
                  >
                    ✓
                  </Box>
                  <Typography variant="body2" sx={{ fontWeight: 600, fontSize: '0.84rem' }}>
                    {isVi
                      ? 'Không có nhắc việc tồn đọng hôm nay'
                      : 'No pending tasks or reminders today'}
                  </Typography>
                  {completedTasks.length > 0 && (
                    <Button
                      size="small"
                      onClick={() => {
                        toggleManualCollapse(false);
                        setActiveTab('completed');
                      }}
                      data-testid="tasks-slim-view-done-btn"
                      sx={{ textTransform: 'none', fontSize: '0.76rem', fontWeight: 600, py: 0.2 }}
                    >
                      {isVi
                        ? `Xem việc đã xong (${completedTasks.length})`
                        : `View completed (${completedTasks.length})`}
                    </Button>
                  )}
                </>
              ) : (
                <>
                  <Typography variant="body2" sx={{ fontWeight: 700, fontSize: '0.85rem' }}>
                    📋 {t.tasks.title}
                  </Typography>
                  {overdueCount > 0 && (
                    <Box
                      component="span"
                      sx={{
                        px: 1,
                        py: 0.2,
                        borderRadius: 99,
                        fontSize: '0.72rem',
                        fontWeight: 700,
                        backgroundColor: 'rgba(220, 38, 38, 0.12)',
                        color: '#dc2626',
                      }}
                    >
                      ⚠ {overdueCount} {isVi ? 'quá hạn' : 'overdue'}
                    </Box>
                  )}
                  <Box
                    component="span"
                    sx={{
                      px: 1,
                      py: 0.2,
                      borderRadius: 99,
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      backgroundColor: 'rgba(25, 118, 210, 0.10)',
                      color: 'primary.main',
                    }}
                  >
                    {pendingTasks.length} {isVi ? 'việc cần làm' : 'pending'}
                  </Box>
                </>
              )}
            </Box>

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              {pendingTasks.length > 0 && (
                <Button
                  size="small"
                  variant="outlined"
                  color="inherit"
                  onClick={() => toggleManualCollapse(false)}
                  data-testid="tasks-expand-btn"
                  sx={{
                    textTransform: 'none',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    borderColor: 'divider',
                  }}
                >
                  {isVi ? 'Mở rộng ▾' : 'Expand ▾'}
                </Button>
              )}

              <Button
                size="small"
                variant="contained"
                disableElevation
                startIcon={<AddIcon fontSize="small" />}
                onClick={handleOpenAddModal}
                disabled={readOnly}
                data-testid="tasks-slim-add-btn"
                sx={{ textTransform: 'none', fontSize: '0.78rem', fontWeight: 600 }}
              >
                {isVi ? 'Thêm nhắc việc' : t.tasks.addTask}
              </Button>
            </Box>
          </Box>
        ) : (
          /* ==================== STATE B: COMPACT ACTIONABLE WORKBENCH ==================== */
          <Box data-testid="tasks-expanded-workbench">
            {/* Row 1: Header + Urgency KPIs + Segmented Tabs + Collapse + Add Button */}
            <Box
              sx={{
                px: 2,
                py: 1.25,
                borderBottom: '1px solid',
                borderBottomColor: 'divider',
                backgroundColor: 'rgba(15, 23, 42, 0.02)',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 1.25,
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexWrap: 'wrap' }}>
                <Typography variant="subtitle1" sx={{ fontWeight: 700, fontSize: '0.92rem' }}>
                  📋 {t.tasks.title}
                </Typography>

                {overdueCount > 0 && (
                  <Box
                    component="span"
                    data-testid="tasks-kpi-overdue"
                    sx={{
                      px: 1,
                      py: 0.2,
                      borderRadius: 99,
                      fontSize: '0.72rem',
                      fontWeight: 700,
                      backgroundColor: 'rgba(220, 38, 38, 0.12)',
                      color: '#dc2626',
                    }}
                  >
                    ⚠ {overdueCount} {isVi ? 'quá hạn' : 'overdue'}
                  </Box>
                )}

                {dueTodayCount > 0 && (
                  <Box
                    component="span"
                    data-testid="tasks-kpi-today"
                    sx={{
                      px: 1,
                      py: 0.2,
                      borderRadius: 99,
                      fontSize: '0.72rem',
                      fontWeight: 600,
                      backgroundColor: 'rgba(217, 119, 6, 0.13)',
                      color: '#b45309',
                    }}
                  >
                    ⏰ {dueTodayCount} {isVi ? 'hôm nay' : 'today'}
                  </Box>
                )}

                {/* Segmented Tabs: Cần làm vs Đã xong */}
                <Box
                  sx={{
                    display: 'inline-flex',
                    p: 0.35,
                    borderRadius: 1.75,
                    border: '1px solid',
                    borderColor: 'divider',
                    backgroundColor: 'rgba(15, 23, 42, 0.04)',
                  }}
                >
                  <Box
                    component="button"
                    type="button"
                    data-testid="tasks-tab-pending"
                    onClick={() => {
                      setActiveTab('pending');
                      setFilterCat('all');
                    }}
                    sx={{
                      px: 1.25,
                      py: 0.4,
                      borderRadius: 1.25,
                      border: 'none',
                      fontSize: '0.75rem',
                      fontWeight: activeTab === 'pending' ? 700 : 500,
                      backgroundColor: activeTab === 'pending' ? '#ffffff' : 'transparent',
                      color: activeTab === 'pending' ? 'primary.main' : 'text.secondary',
                      boxShadow:
                        activeTab === 'pending' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                      cursor: 'pointer',
                    }}
                  >
                    {isVi ? 'Cần làm' : 'Pending'} ({pendingTasks.length})
                  </Box>

                  <Box
                    component="button"
                    type="button"
                    data-testid="tasks-tab-completed"
                    onClick={() => {
                      setActiveTab('completed');
                      setFilterCat('all');
                    }}
                    sx={{
                      px: 1.25,
                      py: 0.4,
                      borderRadius: 1.25,
                      border: 'none',
                      fontSize: '0.75rem',
                      fontWeight: activeTab === 'completed' ? 700 : 500,
                      backgroundColor: activeTab === 'completed' ? '#ffffff' : 'transparent',
                      color: activeTab === 'completed' ? 'primary.main' : 'text.secondary',
                      boxShadow:
                        activeTab === 'completed' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                      cursor: 'pointer',
                    }}
                  >
                    {isVi ? 'Đã xong' : 'Done'} ({completedTasks.length})
                  </Box>
                </Box>
              </Box>

              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                {pendingTasks.length > 0 && (
                  <Button
                    size="small"
                    variant="outlined"
                    color="inherit"
                    onClick={() => toggleManualCollapse(true)}
                    data-testid="tasks-collapse-btn"
                    sx={{
                      textTransform: 'none',
                      fontSize: '0.75rem',
                      color: 'text.secondary',
                      borderColor: 'divider',
                    }}
                  >
                    {isVi ? 'Thu gọn ▴' : 'Collapse ▴'}
                  </Button>
                )}

                <Button
                  size="small"
                  variant="contained"
                  disableElevation
                  startIcon={<AddIcon fontSize="small" />}
                  onClick={handleOpenAddModal}
                  disabled={readOnly}
                  data-testid="tasks-open-modal-btn"
                  sx={{ textTransform: 'none', fontSize: '0.78rem', fontWeight: 600 }}
                >
                  {isVi ? 'Thêm có gắn BG / Hẹn giờ' : t.tasks.addTask}
                </Button>
              </Box>
            </Box>

            {/* Row 2: Category Filter Pills with Live Counts */}
            <Box
              sx={{
                px: 2,
                py: 0.85,
                borderBottom: '1px solid',
                borderBottomColor: 'divider',
                display: 'flex',
                alignItems: 'center',
                gap: 0.75,
                overflowX: 'auto',
              }}
            >
              {FILTER_BAR_CATEGORIES.filter(
                (key) => key !== 'other' || (categoryCounts.other || 0) > 0,
              ).map((key) => {
                const count = categoryCounts[key] || 0;
                const isSelected = filterCat === key;
                const baseLabel =
                  key === 'all'
                    ? isVi
                      ? 'Tất cả'
                      : 'All'
                    : isVi
                      ? WORKSHOP_CATEGORY_MAP[key].filterLabelVi
                      : WORKSHOP_CATEGORY_MAP[key].filterLabelEn;
                const label =
                  key === 'all' || count > 0 ? `${baseLabel} (${count})` : baseLabel;

                return (
                  <Box
                    key={key}
                    component="button"
                    type="button"
                    data-testid={`tasks-filter-${key}`}
                    onClick={() => setFilterCat(key)}
                    sx={{
                      px: 1.25,
                      py: 0.4,
                      borderRadius: 99,
                      border: '1px solid',
                      borderColor: isSelected ? 'primary.main' : 'divider',
                      backgroundColor: isSelected
                        ? 'rgba(25, 118, 210, 0.10)'
                        : 'background.paper',
                      color: isSelected ? 'primary.main' : 'text.primary',
                      fontWeight: isSelected ? 700 : 500,
                      fontSize: '0.74rem',
                      opacity: !isSelected && count === 0 ? 0.62 : 1,
                      whiteSpace: 'nowrap',
                      cursor: 'pointer',
                    }}
                  >
                    {label}
                  </Box>
                );
              })}
            </Box>

            {/* Row 3: 2-Second Inline Quick-Add Bar (Shown on Pending tab when writable) */}
            {!readOnly && activeTab === 'pending' && (
              <Box
                component="form"
                onSubmit={handleQuickAddSubmit}
                data-testid="tasks-quick-add-form"
                sx={{
                  px: 2,
                  py: 0.9,
                  borderBottom: '1px solid',
                  borderBottomColor: 'divider',
                  backgroundColor: 'rgba(15, 23, 42, 0.018)',
                  display: 'flex',
                  flexWrap: { xs: 'wrap', sm: 'nowrap' },
                  alignItems: 'center',
                  gap: 1,
                }}
              >
                <Box
                  component="button"
                  type="button"
                  data-testid="tasks-quick-cat-cycle-btn"
                  aria-haspopup="menu"
                  aria-expanded={Boolean(quickCatMenuAnchor)}
                  onClick={(e: React.MouseEvent<HTMLButtonElement>) =>
                    setQuickCatMenuAnchor(e.currentTarget)
                  }
                  title={
                    isVi ? 'Chọn nhóm công việc' : 'Select task category'
                  }
                  sx={{
                    px: 1.25,
                    py: 0.65,
                    borderRadius: 1.5,
                    border: '1px solid',
                    borderColor: quickCatMenuAnchor ? 'primary.main' : 'divider',
                    backgroundColor: quickCatMenuAnchor
                      ? 'rgba(25, 118, 210, 0.06)'
                      : '#ffffff',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    flexShrink: 0,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 0.5,
                    transition: 'border-color 120ms ease, background-color 120ms ease',
                    '&:hover': {
                      borderColor: 'primary.main',
                      backgroundColor: 'rgba(25, 118, 210, 0.04)',
                    },
                  }}
                >
                  <span>{isVi ? quickCatMeta.filterLabelVi : quickCatMeta.filterLabelEn}</span>
                  <span style={{ fontSize: '0.68rem', opacity: 0.7 }}>
                    {quickCatMenuAnchor ? '▴' : '▾'}
                  </span>
                </Box>

                <Menu
                  anchorEl={quickCatMenuAnchor}
                  open={Boolean(quickCatMenuAnchor)}
                  onClose={() => setQuickCatMenuAnchor(null)}
                  data-testid="tasks-quick-cat-menu"
                  anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
                  transformOrigin={{ vertical: 'top', horizontal: 'left' }}
                  slotProps={{
                    paper: {
                      sx: {
                        mt: 0.5,
                        minWidth: 210,
                        borderRadius: 2,
                        boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
                      },
                    },
                  }}
                >
                  {QUICK_ADD_CYCLE_CATEGORIES.map((catKey) => {
                    const meta = WORKSHOP_CATEGORY_MAP[catKey];
                    const isSelected = catKey === quickCatKey;
                    return (
                      <MenuItem
                        key={catKey}
                        selected={isSelected}
                        data-testid={`tasks-quick-cat-option-${catKey}`}
                        onClick={() => {
                          setQuickCatKey(catKey);
                          setQuickCatMenuAnchor(null);
                          window.setTimeout(() => quickInputRef.current?.focus(), 0);
                        }}
                        sx={{
                          fontSize: '0.82rem',
                          fontWeight: isSelected ? 700 : 500,
                          py: 0.85,
                          display: 'flex',
                          justifyContent: 'space-between',
                          gap: 1.5,
                        }}
                      >
                        <span>{isVi ? meta.modalLabelVi : meta.modalLabelEn}</span>
                        {isSelected && <CheckIcon fontSize="small" color="primary" />}
                      </MenuItem>
                    );
                  })}
                </Menu>

                <Box
                  component="input"
                  ref={quickInputRef}
                  type="text"
                  value={quickTitle}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setQuickTitle(e.target.value)
                  }
                  placeholder={
                    isVi
                      ? `+ Nhập nhanh nhắc việc (${quickCatMeta.placeholderVi}) rồi nhấn Enter...`
                      : `+ Quick reminder (${quickCatMeta.placeholderEn}) — press Enter...`
                  }
                  data-testid="tasks-quick-add-input"
                  sx={{
                    flex: 1,
                    minWidth: 180,
                    px: 1.5,
                    py: 0.65,
                    borderRadius: 1.5,
                    border: '1px solid',
                    borderColor: 'divider',
                    backgroundColor: '#ffffff',
                    fontSize: '0.79rem',
                    fontFamily: 'inherit',
                    outline: 'none',
                    '&:focus': {
                      borderColor: 'primary.main',
                    },
                  }}
                />

                <Button
                  type="submit"
                  size="small"
                  variant="outlined"
                  disabled={!quickTitle.trim()}
                  data-testid="tasks-quick-add-submit"
                  sx={{
                    textTransform: 'none',
                    fontSize: '0.76rem',
                    fontWeight: 600,
                    flexShrink: 0,
                  }}
                >
                  {isVi ? 'Thêm nhanh ↵' : 'Quick Add ↵'}
                </Button>
              </Box>
            )}

            {/* Row 4: Scannable Task Rows */}
            {visibleTasks.length === 0 ? (
              <Box sx={{ px: 2, py: 3, textAlign: 'center' }}>
                <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.82rem' }}>
                  {activeTab === 'completed'
                    ? isVi
                      ? 'Chưa có công việc nào hoàn thành trong 7 ngày gần đây.'
                      : 'No completed tasks in the last 7 days.'
                    : t.tasks.noMatchFilter}
                </Typography>
              </Box>
            ) : (
              <Box
                sx={{
                  maxHeight: showAllRows ? 'none' : 300,
                  overflowY: showAllRows ? 'visible' : 'auto',
                }}
              >
                {visibleTasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    readOnly={readOnly}
                    onToggleComplete={readOnly ? undefined : handleToggleComplete}
                    onSnooze={readOnly ? undefined : handleSnoozeAutoTask}
                    onEdit={
                      readOnly
                        ? undefined
                        : (item) => {
                            setEditingTask(item);
                            setDialogOpen(true);
                          }
                    }
                    onOpenQuote={handleOpenQuote}
                    onCopyPhone={(phone) =>
                      setFeedback({
                        message: isVi
                          ? `📋 Đã copy SĐT ${phone} — sẵn sàng dán vào Zalo!`
                          : `📋 Copied phone ${phone}`,
                      })
                    }
                  />
                ))}
              </Box>
            )}

            {/* Row 5: Show More / Less Footer when > 4 tasks */}
            {sortedFilteredTasks.length > MAX_VISIBLE_DEFAULT && (
              <Box
                sx={{
                  px: 2,
                  py: 0.75,
                  borderTop: '1px solid',
                  borderTopColor: 'divider',
                  backgroundColor: 'rgba(15, 23, 42, 0.02)',
                  textAlign: 'center',
                }}
              >
                <Button
                  size="small"
                  onClick={() => setShowAllRows((prev) => !prev)}
                  data-testid="tasks-toggle-show-all-btn"
                  sx={{ textTransform: 'none', fontSize: '0.76rem', fontWeight: 600 }}
                >
                  {showAllRows
                    ? isVi
                      ? 'Thu gọn bớt danh sách ▴'
                      : 'Show fewer tasks ▴'
                    : isVi
                      ? `Xem thêm ${sortedFilteredTasks.length - MAX_VISIBLE_DEFAULT} công việc khác ▾`
                      : `Show ${sortedFilteredTasks.length - MAX_VISIBLE_DEFAULT} more tasks ▾`}
                </Button>
              </Box>
            )}
          </Box>
        )}
      </Paper>

      {/* Non-Blocking Feedback & Undo Banner */}
      {feedback && (
        <Paper
          elevation={0}
          data-testid="tasks-feedback-banner"
          sx={{
            mt: 1,
            px: 2,
            py: 0.85,
            borderRadius: 2,
            border: '1px solid',
            borderColor: 'primary.main',
            backgroundColor: 'rgba(25, 118, 210, 0.06)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 2,
          }}
        >
          <Typography variant="caption" sx={{ fontWeight: 600, fontSize: '0.78rem' }}>
            {feedback.message}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
            {feedback.undo && (
              <Button
                size="small"
                onClick={async () => {
                  const fn = feedback.undo;
                  setFeedback(null);
                  if (fn) await fn();
                }}
                data-testid="tasks-undo-btn"
                sx={{
                  minWidth: 0,
                  px: 1,
                  py: 0.2,
                  fontSize: '0.76rem',
                  fontWeight: 700,
                  textTransform: 'none',
                }}
              >
                {isVi ? 'Hoàn tác' : 'Undo'}
              </Button>
            )}
            <Button
              size="small"
              color="inherit"
              onClick={() => setFeedback(null)}
              sx={{ minWidth: 0, px: 0.6, py: 0.1, fontSize: '0.74rem' }}
            >
              ✕
            </Button>
          </Box>
        </Paper>
      )}

      {/* Add / Edit Task Modal */}
      <AddTaskDialog
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setEditingTask(null);
        }}
        onSave={handleSaveModal}
        onDelete={editingTask ? handleDeleteFromModal : undefined}
        editingTask={editingTask}
        defaultCategory={quickCatKey}
      />
    </Box>
  );
}
