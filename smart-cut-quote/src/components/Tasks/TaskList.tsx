/**
 * TaskList Component
 * Displays list of tasks with filter/sort options
 */

import { useState, useEffect, useCallback } from 'react';
import { useI18n } from '../../i18n';
import {
  Box,
  Typography,
  Button,
  Select,
  MenuItem,
  FormControl,
  InputLabel,
  Alert,
  CircularProgress,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { useNavigate } from 'react-router-dom';

import TaskCard from './TaskCard';
import AddTaskDialog from './AddTaskDialog';
import {
  getAllTasks,
  createTask,
  updateTask,
  deleteTask,
  type CreateTaskInput,
  type UpdateTaskInput,
} from '../../services/database';
import { populateAutoTasksForSentQuotes, cleanupOrphanedAutoTasks } from '../../services/database/taskMigrationHelper';
import { fixTasksTableSchema } from '../../services/database/fixTasksTable';
import type { Task, TaskPriority } from '@smart-cut/core/database/taskRepository';

export default function TaskList() {
  const { t } = useI18n();
  const navigate = useNavigate();

  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<Task | null>(null);

  // Filters
  const [filterPriority, setFilterPriority] = useState<TaskPriority | 'all'>('all');
  const [sortBy, setSortBy] = useState<'date' | 'priority'>('priority');

  // Load tasks
  const loadTasks = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await getAllTasks();
      setTasks(data);
    } catch (err: any) {
      setError(err.message || 'Failed to load tasks');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // On first load, fix schema and populate auto-tasks
    const initializeTasks = async () => {
      try {
        // Fix tasks table schema first
        await fixTasksTableSchema();

        // Clean up orphaned auto-tasks (tasks for quotes no longer in 'sent' status)
        await cleanupOrphanedAutoTasks();

        // Then populate auto-tasks for existing 'sent' quotes
        await populateAutoTasksForSentQuotes();
      } catch (err) {
        console.error('Failed to initialize tasks:', err);
      }
      loadTasks();
    };

    initializeTasks();

    // Auto-refresh every 30 seconds to check for new tasks
    const interval = setInterval(loadTasks, 30000);

    // Listen for quote status changes to refresh immediately
    const handleQuoteStatusChange = () => {
      console.log('📢 Quote status changed, refreshing tasks...');
      loadTasks();
    };

    window.addEventListener('quote-status-changed', handleQuoteStatusChange);

    return () => {
      clearInterval(interval);
      window.removeEventListener('quote-status-changed', handleQuoteStatusChange);
    };
  }, [loadTasks]);

  // Filter and sort tasks
  const filteredTasks = tasks
    .filter((task) => {
      if (filterPriority === 'all') return true;
      return task.priority === filterPriority;
    })
    .sort((a, b) => {
      if (sortBy === 'priority') {
        const priorityOrder = { high: 1, medium: 2, low: 3 };
        const diff = priorityOrder[a.priority] - priorityOrder[b.priority];
        if (diff !== 0) return diff;
        // If same priority, sort by date (newest first)
        return b.createdAt.getTime() - a.createdAt.getTime();
      }
      // Sort by date (newest first)
      return b.createdAt.getTime() - a.createdAt.getTime();
    });

  // Handle create task
  const handleCreateTask = async (taskData: {
    title: string;
    description?: string;
    priority: TaskPriority;
  }) => {
    try {
      const input: CreateTaskInput = {
        type: 'custom',
        ...taskData,
      };

      await createTask(input);
      setDialogOpen(false);
      setEditingTask(null);
      loadTasks();
    } catch (err: any) {
      setError(err.message || 'Failed to create task');
    }
  };

  // Handle update task
  const handleUpdateTask = async (taskData: {
    title: string;
    description?: string;
    priority: TaskPriority;
  }) => {
    if (!editingTask) return;

    try {
      const updates: UpdateTaskInput = {
        title: taskData.title,
        description: taskData.description,
        priority: taskData.priority,
      };

      await updateTask(editingTask.id, updates);
      setDialogOpen(false);
      setEditingTask(null);
      loadTasks();
    } catch (err: any) {
      setError(err.message || 'Failed to update task');
    }
  };

  // Handle complete task (custom tasks only)
  const handleCompleteTask = async (taskId: string) => {
    if (!confirm('Đánh dấu task này là hoàn thành?')) return;

    try {
      // Complete means delete for custom tasks
      await deleteTask(taskId);
      loadTasks();
    } catch (err: any) {
      setError(err.message || 'Failed to complete task');
    }
  };

  // Handle edit task
  const handleEditTask = (task: Task) => {
    setEditingTask(task);
    setDialogOpen(true);
  };

  // Handle delete task
  const handleDeleteTask = async (taskId: string) => {
    if (!confirm('Xóa task này?')) return;

    try {
      await deleteTask(taskId);
      loadTasks();
    } catch (err: any) {
      setError(err.message || 'Failed to delete task');
    }
  };

  // Handle open quote
  const handleOpenQuote = (quoteId: string) => {
    // Navigate to quote detail or open in new tab
    navigate(`/quotes/${quoteId}`);
  };

  // Handle open dialog
  const handleOpenDialog = () => {
    setEditingTask(null);
    setDialogOpen(true);
  };

  return (
    <Box>
      {/* Header */}
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
        <Typography variant="h6">📋 {t.tasks.title}</Typography>
        <Button
          variant="contained"
          startIcon={<AddIcon />}
          onClick={handleOpenDialog}
          size="small"
        >
          {t.tasks.addTask}
        </Button>
      </Box>

      {/* Filters */}
      <Box sx={{ display: 'flex', gap: 2, mb: 2 }}>
        <FormControl size="small" sx={{ minWidth: 150 }}>
          <InputLabel>{t.tasks.priority}</InputLabel>
          <Select
            value={filterPriority}
            label={t.tasks.priority}
            onChange={(e) => setFilterPriority(e.target.value as TaskPriority | 'all')}
          >
            <MenuItem value="all">{t.tasks.allPriorities}</MenuItem>
            <MenuItem value="high">{t.tasks.urgentOnly}</MenuItem>
            <MenuItem value="medium">{t.tasks.normalOnly}</MenuItem>
            <MenuItem value="low">{t.tasks.lowOnly}</MenuItem>
          </Select>
        </FormControl>

        <FormControl size="small" sx={{ minWidth: 150 }}>
          <InputLabel>{t.tasks.sortBy || 'Sort'}</InputLabel>
          <Select
            value={sortBy}
            label={t.tasks.sortBy || 'Sort'}
            onChange={(e) => setSortBy(e.target.value as 'date' | 'priority')}
          >
            <MenuItem value="priority">{t.tasks.byPriority}</MenuItem>
            <MenuItem value="date">{t.tasks.byDate}</MenuItem>
          </Select>
        </FormControl>
      </Box>

      {/* Error Alert */}
      {error && (
        <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {/* Loading */}
      {loading && (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
          <CircularProgress />
        </Box>
      )}

      {/* Task List */}
      {!loading && filteredTasks.length === 0 && (
        <Box sx={{ textAlign: 'center', py: 4 }}>
          <Typography variant="body2" color="text.secondary">
            {t.tasks.emptyState}
          </Typography>
        </Box>
      )}

      {!loading && filteredTasks.length > 0 && (
        <Box>
          {filteredTasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              onComplete={handleCompleteTask}
              onEdit={handleEditTask}
              onDelete={handleDeleteTask}
              onOpenQuote={handleOpenQuote}
            />
          ))}
        </Box>
      )}

      {/* Add/Edit Task Dialog */}
      <AddTaskDialog
        open={dialogOpen}
        onClose={() => {
          setDialogOpen(false);
          setEditingTask(null);
        }}
        onSave={editingTask ? handleUpdateTask : handleCreateTask}
        editingTask={editingTask}
      />
    </Box>
  );
}
