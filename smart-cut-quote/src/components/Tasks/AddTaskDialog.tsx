/**
 * AddTaskDialog Component
 * Dialog for creating/editing custom tasks
 */

import { useState, useEffect } from 'react';
import { useI18n } from '../../i18n';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Box,
} from '@mui/material';
import type { Task, TaskPriority } from '@smart-cut/core/database/taskRepository';

interface AddTaskDialogProps {
  open: boolean;
  onClose: () => void;
  onSave: (taskData: {
    title: string;
    description?: string;
    priority: TaskPriority;
  }) => void;
  editingTask?: Task | null;
}

export default function AddTaskDialog({
  open,
  onClose,
  onSave,
  editingTask,
}: AddTaskDialogProps) {
  const { t } = useI18n();
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<TaskPriority>('medium');

  // Load editing task data
  useEffect(() => {
    if (editingTask) {
      setTitle(editingTask.title);
      setDescription(editingTask.description || '');
      setPriority(editingTask.priority);
    } else {
      // Reset form
      setTitle('');
      setDescription('');
      setPriority('medium');
    }
  }, [editingTask, open]);

  const handleSave = () => {
    if (!title.trim()) {
      return;
    }

    onSave({
      title: title.trim(),
      description: description.trim() || undefined,
      priority,
    });

    // Reset form
    setTitle('');
    setDescription('');
    setPriority('medium');
  };

  const handleClose = () => {
    setTitle('');
    setDescription('');
    setPriority('medium');
    onClose();
  };

  return (
    <Dialog open={open} onClose={handleClose} maxWidth="sm" fullWidth>
      <DialogTitle>
        {editingTask ? t.tasks.editTask : t.tasks.addNewTask}
      </DialogTitle>
      <DialogContent>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, mt: 1 }}>
          {/* Title */}
          <TextField
            label={t.tasks.taskTitle}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            fullWidth
            autoFocus
            placeholder={t.tasks.titlePlaceholder}
          />

          {/* Description */}
          <TextField
            label={t.tasks.description}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            fullWidth
            multiline
            rows={3}
            placeholder={t.tasks.descriptionPlaceholder || ''}
          />

          {/* Priority */}
          <FormControl fullWidth>
            <InputLabel>{t.tasks.priority}</InputLabel>
            <Select
              value={priority}
              label={t.tasks.priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
            >
              <MenuItem value="high">
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Box sx={{ width: 12, height: 12, borderRadius: '50%', backgroundColor: '#f44336' }} />
                  {t.tasks.priorityUrgent}
                </Box>
              </MenuItem>
              <MenuItem value="medium">
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Box sx={{ width: 12, height: 12, borderRadius: '50%', backgroundColor: '#ff9800' }} />
                  {t.tasks.priorityNormal}
                </Box>
              </MenuItem>
              <MenuItem value="low">
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <Box sx={{ width: 12, height: 12, borderRadius: '50%', backgroundColor: '#4caf50' }} />
                  {t.tasks.priorityLow}
                </Box>
              </MenuItem>
            </Select>
          </FormControl>
        </Box>
      </DialogContent>
      <DialogActions>
        <Button onClick={handleClose}>{t.common.cancel}</Button>
        <Button
          onClick={handleSave}
          variant="contained"
          disabled={!title.trim()}
        >
          {editingTask ? t.common.save : t.tasks.addTask}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
