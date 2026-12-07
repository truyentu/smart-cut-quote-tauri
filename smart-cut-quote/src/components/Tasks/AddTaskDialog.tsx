/**
 * AddTaskDialog Component (v2 — Symmetrical 3×2 Workshop Category Grid,
 * 1-Tap Due Date & Priority Chips, Optional Quote Linking, Zero MUI Select Trap)
 */

import { useState, useEffect, useMemo } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Box,
  Typography,
  IconButton,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import {
  addLocalDaysYmd,
  formatLocalYmd,
  type Task,
  type TaskCategory,
  type TaskPriority,
} from '@smart-cut/core/database/taskRepository';
import { useI18n } from '../../i18n';
import { useQuoteStore } from '../../stores/quoteStore';
import { formatCurrency } from '../../lib/formatCurrency';
import {
  MODAL_WORKSHOP_CATEGORIES,
  WORKSHOP_CATEGORY_MAP,
} from './workshopTaskMeta';

export interface SaveWorkshopTaskPayload {
  title: string;
  description?: string;
  priority: TaskPriority;
  taskCategory: TaskCategory;
  dueAt: string | null;
  quoteId?: string | null;
  quoteName?: string | null;
  clientName?: string | null;
  quoteTotal?: number | null;
}

interface AddTaskDialogProps {
  open: boolean;
  onClose: () => void;
  onSave: (taskData: SaveWorkshopTaskPayload) => void;
  onDelete?: (task: Task) => void;
  editingTask?: Task | null;
  defaultCategory?: TaskCategory;
}

type DuePreset = 'today' | 'tomorrow' | 'in3days' | 'custom' | 'none';

export default function AddTaskDialog({
  open,
  onClose,
  onSave,
  onDelete,
  editingTask,
  defaultCategory = 'material',
}: AddTaskDialogProps) {
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const savedQuotes = useQuoteStore((state) => state.savedQuotes);

  const [category, setCategory] = useState<TaskCategory>(defaultCategory);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [duePreset, setDuePreset] = useState<DuePreset>('today');
  const [customDueYmd, setCustomDueYmd] = useState<string>(() => addLocalDaysYmd(2));
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [selectedQuoteId, setSelectedQuoteId] = useState<string>('');

  const linkableQuotes = useMemo(
    () => savedQuotes.slice(0, 40),
    [savedQuotes],
  );

  useEffect(() => {
    if (!open) return;

    if (editingTask) {
      const safeCat =
        editingTask.taskCategory && editingTask.taskCategory !== 'auto_quote'
          ? editingTask.taskCategory
          : 'other';
      setCategory(safeCat);
      setTitle(editingTask.title);
      setDescription(editingTask.description || '');
      setPriority(editingTask.priority);
      setSelectedQuoteId(editingTask.quoteId || '');

      const today = formatLocalYmd();
      const tomorrow = addLocalDaysYmd(1);
      const in3 = addLocalDaysYmd(3);
      if (!editingTask.dueAt) {
        setDuePreset('none');
      } else if (editingTask.dueAt === today) {
        setDuePreset('today');
      } else if (editingTask.dueAt === tomorrow) {
        setDuePreset('tomorrow');
      } else if (editingTask.dueAt === in3) {
        setDuePreset('in3days');
      } else {
        setDuePreset('custom');
        setCustomDueYmd(editingTask.dueAt);
      }
    } else {
      const initialCat =
        defaultCategory && defaultCategory !== 'auto_quote' ? defaultCategory : 'material';
      setCategory(initialCat);
      setTitle('');
      setDescription('');
      setDuePreset('today');
      setCustomDueYmd(addLocalDaysYmd(2));
      setPriority('medium');
      setSelectedQuoteId('');
    }
  }, [editingTask, open, defaultCategory]);

  const resolvedDueAt = useMemo((): string | null => {
    switch (duePreset) {
      case 'today':
        return formatLocalYmd();
      case 'tomorrow':
        return addLocalDaysYmd(1);
      case 'in3days':
        return addLocalDaysYmd(3);
      case 'custom':
        return customDueYmd || formatLocalYmd();
      case 'none':
      default:
        return null;
    }
  }, [duePreset, customDueYmd]);

  const handleSave = () => {
    if (!title.trim()) return;

    const matchedQuote = selectedQuoteId
      ? linkableQuotes.find((q) => q.id === selectedQuoteId)
      : undefined;

    onSave({
      title: title.trim(),
      description: description.trim() || undefined,
      priority,
      taskCategory: category,
      dueAt: resolvedDueAt,
      quoteId: matchedQuote ? matchedQuote.id : selectedQuoteId || null,
      quoteName: matchedQuote
        ? matchedQuote.quoteNumber
        : selectedQuoteId && editingTask?.quoteId === selectedQuoteId
          ? editingTask.quoteName ?? null
          : null,
      clientName: matchedQuote
        ? matchedQuote.company || matchedQuote.clientName
        : selectedQuoteId && editingTask?.quoteId === selectedQuoteId
          ? editingTask.clientName ?? null
          : null,
      quoteTotal: matchedQuote
        ? matchedQuote.summary?.total ?? null
        : selectedQuoteId && editingTask?.quoteId === selectedQuoteId
          ? editingTask.quoteTotal ?? null
          : null,
    });
  };

  const activeCatMeta = WORKSHOP_CATEGORY_MAP[category] || WORKSHOP_CATEGORY_MAP.other;

  const chipButtonSx = (active: boolean) => ({
    px: 1.5,
    py: 0.9,
    borderRadius: 2,
    border: '1px solid',
    borderColor: active ? 'primary.main' : 'divider',
    backgroundColor: active ? 'rgba(25, 118, 210, 0.10)' : 'background.paper',
    color: active ? 'primary.main' : 'text.primary',
    fontWeight: active ? 700 : 500,
    fontSize: '0.78rem',
    textAlign: 'left' as const,
    cursor: 'pointer',
    transition: 'all 0.15s ease',
    '&:hover': {
      borderColor: active ? 'primary.main' : 'text.secondary',
      backgroundColor: active ? 'rgba(25, 118, 210, 0.14)' : 'rgba(15, 23, 42, 0.03)',
    },
  });

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      PaperProps={{
        sx: { maxWidth: 580, borderRadius: 3 },
      }}
    >
      <DialogTitle
        sx={{
          pb: 1,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 2,
        }}
      >
        <Box>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
            {editingTask
              ? isVi
                ? 'Chỉnh sửa công việc'
                : t.tasks.editTask
              : isVi
                ? 'Thêm công việc / nhắc nhở xưởng'
                : t.tasks.addNewTask}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {isVi
              ? 'Chọn nhanh nhóm việc 1 chạm · Nhấn Enter để lưu ngay'
              : 'Pick category & due date in 1 tap · Press Enter to save'}
          </Typography>
        </Box>
        <IconButton size="small" onClick={onClose} aria-label="close">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ pt: 1 }}>
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.25, mt: 0.5 }}>
          {/* 1. Symmetrical 3x2 Workshop Category Grid */}
          <Box>
            <Typography
              variant="caption"
              sx={{ fontWeight: 600, color: 'text.secondary', display: 'block', mb: 0.75 }}
            >
              {isVi ? '1. Nhóm công việc' : '1. Task Category'}
            </Typography>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: {
                  xs: 'repeat(2, minmax(0, 1fr))',
                  sm: 'repeat(3, minmax(0, 1fr))',
                },
                gap: 1,
              }}
            >
              {MODAL_WORKSHOP_CATEGORIES.map((catKey) => {
                const meta = WORKSHOP_CATEGORY_MAP[catKey];
                const isSelected = category === catKey;
                return (
                  <Box
                    key={catKey}
                    component="button"
                    type="button"
                    data-testid={`modal-cat-${catKey}`}
                    onClick={() => setCategory(catKey)}
                    sx={chipButtonSx(isSelected)}
                  >
                    {isVi ? meta.modalLabelVi : meta.modalLabelEn}
                  </Box>
                );
              })}
            </Box>
          </Box>

          {/* 2. Content & Optional Note */}
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            <TextField
              size="small"
              label={isVi ? '2. Nội dung cần làm *' : `${t.tasks.taskTitle} *`}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && title.trim()) {
                  e.preventDefault();
                  handleSave();
                }
              }}
              fullWidth
              autoFocus
              placeholder={isVi ? activeCatMeta.placeholderVi : activeCatMeta.placeholderEn}
              inputProps={{ 'data-testid': 'modal-task-title-input' }}
            />

            <TextField
              size="small"
              label={
                isVi
                  ? 'Ghi chú thêm / SĐT liên hệ (tùy chọn)'
                  : t.tasks.description
              }
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && title.trim()) {
                  e.preventDefault();
                  handleSave();
                }
              }}
              fullWidth
              placeholder={
                isVi
                  ? 'VD: Đại lý Hòa Phát hẹn giao trước 9h sáng...'
                  : t.tasks.descriptionPlaceholder || ''
              }
              inputProps={{ 'data-testid': 'modal-task-desc-input' }}
            />
          </Box>

          {/* 3. Full-Width Non-Wrapping Due Date Chips + Optional Date Picker */}
          <Box>
            <Typography
              variant="caption"
              sx={{ fontWeight: 600, color: 'text.secondary', display: 'block', mb: 0.75 }}
            >
              {isVi ? '3. Hạn xử lý (1 chạm)' : '3. Due Date (1 tap)'}
            </Typography>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
              {(
                [
                  { id: 'today', vi: '⏰ Hôm nay', en: '⏰ Today' },
                  { id: 'tomorrow', vi: 'Ngày mai', en: 'Tomorrow' },
                  { id: 'in3days', vi: '3 ngày tới', en: 'In 3 days' },
                  { id: 'custom', vi: '📅 Chọn ngày...', en: '📅 Pick date...' },
                  { id: 'none', vi: 'Không hẹn', en: 'No due date' },
                ] as const
              ).map((opt) => (
                <Box
                  key={opt.id}
                  component="button"
                  type="button"
                  data-testid={`modal-due-${opt.id}`}
                  onClick={() => setDuePreset(opt.id)}
                  sx={{
                    ...chipButtonSx(duePreset === opt.id),
                    py: 0.65,
                    px: 1.35,
                    textAlign: 'center',
                  }}
                >
                  {isVi ? opt.vi : opt.en}
                </Box>
              ))}

              {duePreset === 'custom' && (
                <Box
                  component="input"
                  type="date"
                  value={customDueYmd}
                  onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                    setCustomDueYmd(e.target.value)
                  }
                  data-testid="modal-custom-date-input"
                  sx={{
                    px: 1.2,
                    py: 0.55,
                    borderRadius: 1.5,
                    border: '1px solid',
                    borderColor: 'primary.main',
                    fontSize: '0.78rem',
                    fontFamily: 'inherit',
                  }}
                />
              )}
            </Box>
          </Box>

          {/* 4. Priority + 5. Optional Quote Link Side-by-Side */}
          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: '1fr 1.2fr' },
              gap: 2,
            }}
          >
            <Box>
              <Typography
                variant="caption"
                sx={{ fontWeight: 600, color: 'text.secondary', display: 'block', mb: 0.75 }}
              >
                {isVi ? '4. Mức ưu tiên' : `4. ${t.tasks.priority}`}
              </Typography>
              <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 0.75 }}>
                {(
                  [
                    { id: 'high', vi: '🔴 Gấp', en: '🔴 Urgent' },
                    { id: 'medium', vi: '🟠 Vừa', en: '🟠 Normal' },
                    { id: 'low', vi: '🟢 Thấp', en: '🟢 Low' },
                  ] as const
                ).map((p) => (
                  <Box
                    key={p.id}
                    component="button"
                    type="button"
                    data-testid={`modal-prio-${p.id}`}
                    onClick={() => setPriority(p.id)}
                    sx={{
                      ...chipButtonSx(priority === p.id),
                      py: 0.7,
                      px: 1,
                      textAlign: 'center',
                    }}
                  >
                    {isVi ? p.vi : p.en}
                  </Box>
                ))}
              </Box>
            </Box>

            <Box>
              <Typography
                variant="caption"
                sx={{ fontWeight: 600, color: 'text.secondary', display: 'block', mb: 0.75 }}
              >
                {isVi ? '5. Gắn với Báo giá (tùy chọn)' : '5. Link to Quote (optional)'}
              </Typography>
              <Box
                component="select"
                value={selectedQuoteId}
                onChange={(e: React.ChangeEvent<HTMLSelectElement>) =>
                  setSelectedQuoteId(e.target.value)
                }
                data-testid="modal-quote-link-select"
                sx={{
                  width: '100%',
                  px: 1.25,
                  py: 0.85,
                  borderRadius: 2,
                  border: '1px solid',
                  borderColor: 'divider',
                  backgroundColor: 'background.paper',
                  color: 'text.primary',
                  fontSize: '0.78rem',
                  fontFamily: 'inherit',
                  outline: 'none',
                  '&:focus': {
                    borderColor: 'primary.main',
                  },
                }}
              >
                <option value="">
                  {isVi ? '— Không gắn báo giá cụ thể —' : '— Not linked to a quote —'}
                </option>
                {linkableQuotes.map((q) => (
                  <option key={q.id} value={q.id}>
                    {q.quoteNumber} · {q.company || q.clientName}
                    {q.summary?.total ? ` (${formatCurrency(q.summary.total)})` : ''}
                  </option>
                ))}
              </Box>
            </Box>
          </Box>
        </Box>
      </DialogContent>

      <DialogActions
        sx={{
          px: 3,
          py: 2,
          borderTop: '1px solid',
          borderTopColor: 'divider',
          justifyContent: 'space-between',
        }}
      >
        {editingTask && onDelete ? (
          <Button
            color="error"
            size="small"
            onClick={() => onDelete(editingTask)}
            data-testid="modal-delete-task-btn"
            sx={{ textTransform: 'none', fontWeight: 600 }}
          >
            {isVi ? '🗑 Xóa công việc này' : '🗑 Delete task'}
          </Button>
        ) : (
          <span />
        )}

        <Box sx={{ display: 'flex', gap: 1 }}>
          <Button onClick={onClose} color="inherit" sx={{ textTransform: 'none' }}>
            {t.common.cancel}
          </Button>
          <Button
            onClick={handleSave}
            variant="contained"
            disableElevation
            disabled={!title.trim()}
            data-testid="modal-save-task-btn"
            sx={{ textTransform: 'none', fontWeight: 600, px: 2.5 }}
          >
            {editingTask
              ? t.common.save
              : isVi
                ? 'Lưu công việc ↵'
                : t.tasks.addTask}
          </Button>
        </Box>
      </DialogActions>
    </Dialog>
  );
}
