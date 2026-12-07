/**
 * DueDatePopover — 1-click promised delivery date quick picker for Dashboard QuoteGrid.
 */

import { useState, useEffect } from 'react';
import { Box, Button, Divider, Popover, Stack, TextField, Typography } from '@mui/material';
import { formatLocalYmdDate } from '@smart-cut/core/services/miniErpHelpers';
import { useI18n } from '../../i18n';

interface DueDatePopoverProps {
  anchorEl: HTMLElement | null;
  currentDueDate: string | null;
  onClose: () => void;
  onSelectDate: (ymd: string | null) => void;
}

function addDaysYmd(offsetDays: number): string {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return formatLocalYmdDate(d);
}

export default function DueDatePopover({
  anchorEl,
  currentDueDate,
  onClose,
  onSelectDate,
}: DueDatePopoverProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const [customDate, setCustomDate] = useState(currentDueDate || '');

  useEffect(() => {
    setCustomDate(currentDueDate || '');
  }, [currentDueDate, anchorEl]);

  return (
    <Popover
      open={Boolean(anchorEl)}
      anchorEl={anchorEl}
      onClose={onClose}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      transformOrigin={{ vertical: 'top', horizontal: 'left' }}
      PaperProps={{ sx: { p: 1.5, width: 225, borderRadius: 2 } }}
      data-testid="due-date-popover"
    >
      <Typography variant="caption" fontWeight={700} color="text.secondary" sx={{ display: 'block', mb: 1 }}>
        {isVi ? 'Cập nhật ngày hẹn giao:' : 'Set promised delivery date:'}
      </Typography>

      <Stack spacing={0.75}>
        <Button
          size="small"
          variant="outlined"
          fullWidth
          onClick={() => {
            onSelectDate(addDaysYmd(0));
            onClose();
          }}
          data-testid="due-preset-today"
          sx={{ justifyContent: 'flex-start', textTransform: 'none', fontWeight: 600 }}
        >
          {isVi ? '📅 Hôm nay' : '📅 Today'}
        </Button>
        <Button
          size="small"
          variant="outlined"
          fullWidth
          onClick={() => {
            onSelectDate(addDaysYmd(1));
            onClose();
          }}
          data-testid="due-preset-tomorrow"
          sx={{ justifyContent: 'flex-start', textTransform: 'none', fontWeight: 600 }}
        >
          {isVi ? '📅 Ngày mai (+1 ngày)' : '📅 Tomorrow (+1d)'}
        </Button>
        <Button
          size="small"
          variant="outlined"
          fullWidth
          onClick={() => {
            onSelectDate(addDaysYmd(3));
            onClose();
          }}
          data-testid="due-preset-3days"
          sx={{ justifyContent: 'flex-start', textTransform: 'none', fontWeight: 600 }}
        >
          {isVi ? '📅 Sau 3 ngày (+3 ngày)' : '📅 In 3 days (+3d)'}
        </Button>

        <Divider sx={{ my: 0.5 }} />

        <TextField
          type="date"
          size="small"
          fullWidth
          value={customDate}
          onChange={(e) => {
            const val = e.target.value;
            setCustomDate(val);
            if (val) {
              onSelectDate(val);
              onClose();
            }
          }}
          inputProps={{ 'data-testid': 'due-custom-date-input' }}
        />

        {currentDueDate && (
          <Button
            size="small"
            color="inherit"
            onClick={() => {
              onSelectDate(null);
              onClose();
            }}
            sx={{ textTransform: 'none', fontSize: '0.75rem' }}
          >
            {isVi ? 'Xóa ngày hẹn giao' : 'Clear due date'}
          </Button>
        )}
      </Stack>
    </Popover>
  );
}
