/**
 * TaskCard Component (v2 — Compact 2-Line F-Pattern Workshop Row)
 */

import { useMemo } from 'react';
import { Box, Button, Tooltip, Typography } from '@mui/material';
import type { Task, TaskPriority } from '@smart-cut/core/database/taskRepository';
import { useI18n } from '../../i18n';
import { formatCurrency } from '../../lib/formatCurrency';
import {
  WORKSHOP_CATEGORY_MAP,
  formatRelativeTaskTime,
  resolveTaskDueBadge,
} from './workshopTaskMeta';

export interface TaskCardProps {
  task: Task;
  readOnly?: boolean;
  onToggleComplete?: (task: Task) => void;
  onSnooze?: (task: Task) => void;
  onEdit?: (task: Task) => void;
  onOpenQuote?: (quoteId: string) => void;
  onCopyPhone?: (phone: string) => void;
}

const PRIORITY_ACCENT: Record<TaskPriority, string> = {
  high: '#dc2626',
  medium: '#d97706',
  low: '#16a34a',
};

export default function TaskCard({
  task,
  readOnly = false,
  onToggleComplete,
  onSnooze,
  onEdit,
  onOpenQuote,
  onCopyPhone,
}: TaskCardProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';

  const isDone = task.status === 'completed';
  const catMeta = WORKSHOP_CATEGORY_MAP[task.taskCategory] || WORKSHOP_CATEGORY_MAP.other;
  const accentColor = isDone ? '#cbd5e1' : PRIORITY_ACCENT[task.priority] || '#d97706';

  const dueBadge = useMemo(() => resolveTaskDueBadge(task, isVi), [task, isVi]);

  const timeLabel = useMemo(() => {
    if (isDone) {
      return formatRelativeTaskTime(
        task.completedAt || task.createdAt,
        isVi,
        isVi ? 'Hoàn thành' : 'Completed',
      );
    }
    return formatRelativeTaskTime(
      task.createdAt,
      isVi,
      task.type === 'auto' ? (isVi ? 'Gửi' : 'Sent') : (isVi ? 'Tạo' : 'Added'),
    );
  }, [isDone, task.completedAt, task.createdAt, task.type, isVi]);

  const handlePhoneClick = () => {
    if (!task.clientPhone) return;
    const digits = task.clientPhone.replace(/[^\d+]/g, '');
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(digits || task.clientPhone).catch(() => {});
    }
    onCopyPhone?.(task.clientPhone);
  };

  return (
    <Box
      data-testid={`task-row-${task.id}`}
      sx={{
        px: 2,
        py: 1.25,
        display: 'flex',
        flexDirection: { xs: 'column', sm: 'row' },
        alignItems: { xs: 'stretch', sm: 'center' },
        justifyContent: 'space-between',
        gap: 1.5,
        borderLeft: `3.5px solid ${accentColor}`,
        borderBottom: '1px solid',
        borderBottomColor: 'divider',
        backgroundColor:
          dueBadge?.tone === 'overdue' ? 'rgba(220, 38, 38, 0.03)' : 'background.paper',
        transition: 'background-color 0.15s ease',
        '&:hover': {
          backgroundColor:
            dueBadge?.tone === 'overdue'
              ? 'rgba(220, 38, 38, 0.055)'
              : 'rgba(15, 23, 42, 0.025)',
        },
        '&:last-of-type': {
          borderBottom: 'none',
        },
      }}
    >
      {/* Left F-Pattern Column: 1-Tap Check / Auto Indicator + Primary Title + Secondary Context */}
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.5, minWidth: 0, flex: 1 }}>
        {task.type === 'custom' ? (
          <Tooltip
            title={
              isDone
                ? isVi
                  ? 'Khôi phục về Cần làm'
                  : 'Restore to Pending'
                : isVi
                  ? 'Tích hoàn thành (1 chạm)'
                  : 'Complete task (1 tap)'
            }
          >
            <span>
              <Box
                component="button"
                type="button"
                disabled={readOnly || !onToggleComplete}
                onClick={() => onToggleComplete?.(task)}
                aria-label={
                  isDone
                    ? isVi
                      ? 'Khôi phục công việc'
                      : 'Restore task'
                    : isVi
                      ? 'Hoàn thành công việc'
                      : 'Complete task'
                }
                data-testid={`task-toggle-${task.id}`}
                sx={{
                  mt: '2px',
                  width: 20,
                  height: 20,
                  borderRadius: '50%',
                  border: `2px solid ${isDone ? '#16a34a' : accentColor}`,
                  backgroundColor: isDone ? '#16a34a' : '#ffffff',
                  color: isDone ? '#ffffff' : 'transparent',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '11px',
                  fontWeight: 800,
                  lineHeight: 1,
                  p: 0,
                  cursor: readOnly ? 'default' : 'pointer',
                  flexShrink: 0,
                  transition: 'all 0.15s ease',
                  '&:hover:not(:disabled)': {
                    borderColor: '#16a34a',
                    backgroundColor: isDone ? '#15803d' : 'rgba(22, 163, 74, 0.12)',
                    color: isDone ? '#ffffff' : '#16a34a',
                  },
                }}
              >
                ✓
              </Box>
            </span>
          </Tooltip>
        ) : (
          <Tooltip
            title={
              isVi
                ? 'Tự động đóng khi báo giá chuyển sang Đã chấp nhận hoặc Từ chối'
                : 'Closes automatically when quote is Accepted or Rejected'
            }
          >
            <Box
              sx={{
                mt: '2px',
                width: 20,
                height: 20,
                borderRadius: '50%',
                backgroundColor: 'rgba(25, 118, 210, 0.12)',
                color: 'primary.main',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: '11px',
                fontWeight: 700,
                flexShrink: 0,
              }}
            >
              ⚡
            </Box>
          </Tooltip>
        )}

        <Box sx={{ minWidth: 0, flex: 1 }}>
          {/* Line 1: Category Pill + Bold Task Title + Linked Quote Chip */}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.85, flexWrap: 'wrap' }}>
            <Box
              component="span"
              sx={{
                px: 0.9,
                py: 0.2,
                borderRadius: 1,
                fontSize: '0.72rem',
                fontWeight: 600,
                backgroundColor:
                  task.type === 'auto' ? 'rgba(25, 118, 210, 0.10)' : 'rgba(15, 23, 42, 0.06)',
                color: task.type === 'auto' ? 'primary.main' : 'text.primary',
                flexShrink: 0,
              }}
            >
              {isVi ? catMeta.badgeVi : catMeta.badgeEn}
            </Box>

            <Typography
              variant="body2"
              sx={{
                fontWeight: 600,
                fontSize: '0.86rem',
                color: isDone ? 'text.secondary' : 'text.primary',
                textDecoration: isDone ? 'line-through' : 'none',
                wordBreak: 'break-word',
              }}
            >
              {task.title}
            </Typography>

            {task.quoteId && task.quoteName && onOpenQuote && (
              <Box
                component="button"
                type="button"
                onClick={() => onOpenQuote(task.quoteId!)}
                data-testid={`task-quote-chip-${task.id}`}
                sx={{
                  px: 0.9,
                  py: 0.2,
                  borderRadius: 1,
                  border: 'none',
                  backgroundColor: 'rgba(25, 118, 210, 0.10)',
                  color: 'primary.main',
                  fontSize: '0.73rem',
                  fontWeight: 700,
                  fontVariantNumeric: 'tabular-nums',
                  cursor: 'pointer',
                  '&:hover': {
                    textDecoration: 'underline',
                    backgroundColor: 'rgba(25, 118, 210, 0.16)',
                  },
                }}
              >
                {task.quoteName} ↗
              </Box>
            )}
          </Box>

          {/* Line 2: Quote Value / Description / 1-Click Phone Copy / Relative Timestamp */}
          <Box
            sx={{
              mt: 0.35,
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              flexWrap: 'wrap',
              color: 'text.secondary',
              fontSize: '0.75rem',
            }}
          >
            {typeof task.quoteTotal === 'number' && task.quoteTotal > 0 && (
              <Box
                component="span"
                sx={{ fontWeight: 600, color: 'text.primary', fontVariantNumeric: 'tabular-nums' }}
              >
                {isVi ? 'Giá trị:' : 'Total:'} {formatCurrency(task.quoteTotal)}
              </Box>
            )}

            {task.description && (
              <Box component="span" sx={{ color: 'text.secondary' }}>
                {task.description}
              </Box>
            )}

            {task.clientPhone && (
              <Tooltip
                title={
                  isVi
                    ? 'Bấm để copy SĐT dán vào Zalo / Điện thoại'
                    : 'Click to copy phone number'
                }
              >
                <Box
                  component="button"
                  type="button"
                  onClick={handlePhoneClick}
                  data-testid={`task-copy-phone-${task.id}`}
                  sx={{
                    px: 0.8,
                    py: 0.1,
                    borderRadius: 1,
                    border: '1px solid',
                    borderColor: 'divider',
                    backgroundColor: '#ffffff',
                    color: 'text.primary',
                    fontSize: '0.72rem',
                    fontWeight: 600,
                    fontVariantNumeric: 'tabular-nums',
                    cursor: 'pointer',
                    '&:hover': {
                      borderColor: 'primary.main',
                      color: 'primary.main',
                    },
                  }}
                >
                  📞 {task.clientPhone}
                </Box>
              </Tooltip>
            )}

            <Box component="span">• {timeLabel}</Box>
          </Box>
        </Box>
      </Box>

      {/* Right Column: Due Status Pill + Contextual Row Actions */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: { xs: 'flex-end', sm: 'flex-end' },
          gap: 1,
          flexShrink: 0,
        }}
      >
        {dueBadge && (
          <Box
            component="span"
            data-testid={`task-due-badge-${task.id}`}
            sx={{
              px: 1,
              py: 0.3,
              borderRadius: 1,
              fontSize: '0.72rem',
              fontWeight: dueBadge.tone === 'overdue' || dueBadge.tone === 'today' ? 700 : 500,
              backgroundColor:
                dueBadge.tone === 'overdue'
                  ? 'rgba(220, 38, 38, 0.11)'
                  : dueBadge.tone === 'today'
                    ? 'rgba(217, 119, 6, 0.13)'
                    : dueBadge.tone === 'snoozed'
                      ? 'rgba(25, 118, 210, 0.10)'
                      : 'rgba(15, 23, 42, 0.06)',
              color:
                dueBadge.tone === 'overdue'
                  ? '#dc2626'
                  : dueBadge.tone === 'today'
                    ? '#b45309'
                    : dueBadge.tone === 'snoozed'
                      ? 'primary.main'
                      : 'text.secondary',
              whiteSpace: 'nowrap',
            }}
          >
            {dueBadge.tone === 'overdue' ? '⚠ ' : dueBadge.tone === 'today' ? '⏰ ' : ''}
            {dueBadge.label}
          </Box>
        )}

        {task.type === 'auto' && !isDone && (
          <>
            {onSnooze && !readOnly && (
              <Tooltip
                title={
                  isVi
                    ? 'Khách hẹn trả lời sau — Dời nhắc nhở thêm 24 giờ'
                    : 'Snooze reminder for 24 hours'
                }
              >
                <Button
                  size="small"
                  variant="outlined"
                  color="inherit"
                  onClick={() => onSnooze(task)}
                  data-testid={`task-snooze-${task.id}`}
                  sx={{
                    minWidth: 0,
                    px: 1.2,
                    py: 0.35,
                    fontSize: '0.74rem',
                    fontWeight: 600,
                    textTransform: 'none',
                    borderColor: 'divider',
                  }}
                >
                  {isVi ? '⏰ Hẹn mai' : '⏰ +24h'}
                </Button>
              </Tooltip>
            )}

            {task.quoteId && onOpenQuote && (
              <Button
                size="small"
                variant="contained"
                disableElevation
                onClick={() => onOpenQuote(task.quoteId!)}
                data-testid={`task-open-quote-${task.id}`}
                sx={{
                  minWidth: 0,
                  px: 1.35,
                  py: 0.35,
                  fontSize: '0.74rem',
                  fontWeight: 600,
                  textTransform: 'none',
                }}
              >
                {isVi ? 'Mở BG →' : 'Open Quote →'}
              </Button>
            )}
          </>
        )}

        {task.type === 'custom' && !isDone && onEdit && !readOnly && (
          <Button
            size="small"
            variant="outlined"
            color="inherit"
            onClick={() => onEdit(task)}
            data-testid={`task-edit-${task.id}`}
            sx={{
              minWidth: 0,
              px: 1.15,
              py: 0.3,
              fontSize: '0.74rem',
              fontWeight: 500,
              textTransform: 'none',
              color: 'text.secondary',
              borderColor: 'divider',
            }}
          >
            {isVi ? 'Sửa' : 'Edit'}
          </Button>
        )}
      </Box>
    </Box>
  );
}
