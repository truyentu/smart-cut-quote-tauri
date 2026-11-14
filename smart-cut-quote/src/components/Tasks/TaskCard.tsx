/**
 * TaskCard Component
 * Displays a single task with actions
 */

import { useMemo } from 'react';
import { useI18n } from '../../i18n';
import {
  Box,
  Card,
  CardContent,
  Typography,
  IconButton,
  Tooltip,
  Chip,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import EditIcon from '@mui/icons-material/Edit';
import DeleteIcon from '@mui/icons-material/Delete';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import WarningIcon from '@mui/icons-material/Warning';
import type { Task } from '@smart-cut/core/database/taskRepository';

interface TaskCardProps {
  task: Task;
  onComplete?: (taskId: string) => void;
  onEdit?: (task: Task) => void;
  onDelete?: (taskId: string) => void;
  onOpenQuote?: (quoteId: string) => void;
}

export default function TaskCard({
  task,
  onComplete,
  onEdit,
  onDelete,
  onOpenQuote,
}: TaskCardProps) {
  const { t } = useI18n();

  // Check if task is overdue (auto task > 1 hour old)
  const isOverdue = useMemo(() => {
    if (task.type !== 'auto') return false;
    const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000);
    return task.createdAt < oneHourAgo;
  }, [task.type, task.createdAt]);

  // Priority colors
  const priorityColors = {
    high: '#f44336',    // Red
    medium: '#ff9800',  // Orange/Yellow
    low: '#4caf50',     // Green
  };

  const priorityLabels = {
    high: t.tasks.priorityUrgent,
    medium: t.tasks.priorityNormal,
    low: t.tasks.priorityLow,
  };

  // Calculate time since created
  const timeSinceCreated = useMemo(() => {
    const now = new Date();
    const diffMs = now.getTime() - task.createdAt.getTime();
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffMins = Math.floor((diffMs % (1000 * 60 * 60)) / (1000 * 60));

    if (diffHours > 0) {
      return `${diffHours} giờ trước`;
    }
    return `${diffMins} phút trước`;
  }, [task.createdAt]);

  return (
    <Card
      sx={{
        mb: 1.5,
        borderLeft: `4px solid ${priorityColors[task.priority]}`,
        backgroundColor: isOverdue ? '#ffebee' : 'background.paper',
        animation: isOverdue ? 'pulse 2s ease-in-out infinite' : 'none',
        '@keyframes pulse': {
          '0%, 100%': {
            opacity: 1,
          },
          '50%': {
            opacity: 0.85,
          },
        },
      }}
    >
      <CardContent>
        {/* Header Row */}
        <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', mb: 1 }}>
          <Box sx={{ flex: 1 }}>
            {/* Task Type Badge */}
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 0.5 }}>
              <Chip
                label={task.type === 'auto' ? 'AUTO' : t.tasks.customType || 'Custom'}
                size="small"
                sx={{
                  backgroundColor: task.type === 'auto' ? '#e3f2fd' : '#f3e5f5',
                  color: task.type === 'auto' ? '#1976d2' : '#9c27b0',
                  fontWeight: 'bold',
                  fontSize: '0.7rem',
                }}
              />
              <Chip
                label={priorityLabels[task.priority]}
                size="small"
                sx={{
                  backgroundColor: priorityColors[task.priority],
                  color: 'white',
                  fontWeight: 'bold',
                  fontSize: '0.7rem',
                }}
              />
              {isOverdue && (
                <Chip
                  icon={<WarningIcon sx={{ color: 'white !important' }} />}
                  label={t.tasks.overdue.toUpperCase()}
                  size="small"
                  sx={{
                    backgroundColor: '#d32f2f',
                    color: 'white',
                    fontWeight: 'bold',
                    fontSize: '0.7rem',
                  }}
                />
              )}
            </Box>

            {/* Task Title */}
            <Typography variant="body1" fontWeight="medium">
              {task.title}
            </Typography>

            {/* Task Description */}
            {task.description && (
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                {task.description}
              </Typography>
            )}

            {/* Time Info */}
            <Typography variant="caption" color="text.secondary" sx={{ mt: 0.5, display: 'block' }}>
              {task.type === 'auto' && isOverdue && '⚠️ '}
              {task.type === 'auto' ? 'Gửi' : 'Tạo'} {timeSinceCreated}
            </Typography>
          </Box>

          {/* Actions */}
          <Box sx={{ display: 'flex', gap: 0.5, ml: 2 }}>
            {/* Open Quote (for auto tasks) */}
            {task.type === 'auto' && task.quoteId && onOpenQuote && (
              <Tooltip title="Xem báo giá">
                <IconButton
                  size="small"
                  onClick={() => onOpenQuote(task.quoteId!)}
                  sx={{ color: 'primary.main' }}
                >
                  <OpenInNewIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}

            {/* Complete (only for custom tasks) */}
            {task.type === 'custom' && onComplete && (
              <Tooltip title="Hoàn thành">
                <IconButton
                  size="small"
                  onClick={() => onComplete(task.id)}
                  sx={{ color: 'success.main' }}
                >
                  <CheckCircleIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}

            {/* Edit (only for custom tasks) */}
            {task.type === 'custom' && onEdit && (
              <Tooltip title="Sửa">
                <IconButton
                  size="small"
                  onClick={() => onEdit(task)}
                  sx={{ color: 'info.main' }}
                >
                  <EditIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}

            {/* Delete (only for custom tasks) */}
            {task.type === 'custom' && onDelete && (
              <Tooltip title="Xóa">
                <IconButton
                  size="small"
                  onClick={() => onDelete(task.id)}
                  sx={{ color: 'error.main' }}
                >
                  <DeleteIcon fontSize="small" />
                </IconButton>
              </Tooltip>
            )}
          </Box>
        </Box>
      </CardContent>
    </Card>
  );
}
