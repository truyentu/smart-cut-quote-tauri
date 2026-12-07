/**
 * DateRangeFilter
 * Preset period selector + custom date range picker
 */

import { useState, useCallback } from 'react';
import {
  Box,
  ToggleButtonGroup,
  ToggleButton,
  TextField,
  Stack,
  Chip,
} from '@mui/material';
import type { DateRange, ReportPeriod } from '../../types/reporting';
import { useI18n } from '../../i18n';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';

interface Props {
  value: DateRange;
  onChange: (range: DateRange) => void;
}

export default function DateRangeFilter({ value, onChange }: Props) {
  const { t } = useI18n();
  const { isMobile } = useResponsiveLayout();
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  const handlePreset = useCallback((_: any, newPeriod: ReportPeriod | null) => {
    if (!newPeriod) return;
    const range = buildDateRange(newPeriod);
    onChange(range);
  }, [onChange]);

  const handleCustomFrom = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setCustomFrom(val);
    if (val && customTo) {
      onChange({ from: new Date(val), to: new Date(customTo + 'T23:59:59'), label: 'custom' });
    }
  }, [customTo, onChange]);

  const handleCustomTo = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setCustomTo(val);
    if (customFrom && val) {
      onChange({ from: new Date(customFrom), to: new Date(val + 'T23:59:59'), label: 'custom' });
    }
  }, [customFrom, onChange]);

  const rpt = t.reports;

  if (isMobile) {
    const mobileOptions: { id: ReportPeriod; label: string }[] = [
      { id: 'this_week', label: rpt.thisWeek },
      { id: 'this_month', label: rpt.thisMonth },
      { id: 'last_month', label: rpt.lastMonth },
      { id: 'this_quarter', label: rpt.thisQuarter },
      { id: 'this_year', label: rpt.thisYear },
      { id: 'custom', label: rpt.custom },
    ];
    return (
      <Stack spacing={1.25}>
        <Box
          data-testid="reports-date-chips-mobile"
          sx={{ display: 'flex', gap: 0.75, overflowX: 'auto', pb: 0.5, maxWidth: '100%' }}
        >
          {mobileOptions.map((opt) => (
            <Chip
              key={opt.id}
              label={opt.label}
              color={value.label === opt.id ? 'primary' : 'default'}
              variant={value.label === opt.id ? 'filled' : 'outlined'}
              onClick={() => onChange(buildDateRange(opt.id))}
              sx={{ flexShrink: 0, minHeight: 36, fontWeight: value.label === opt.id ? 700 : 500 }}
            />
          ))}
        </Box>
        {value.label === 'custom' && (
          <Stack direction="row" spacing={1} alignItems="center">
            <TextField
              type="date"
              size="small"
              value={customFrom}
              onChange={handleCustomFrom}
              slotProps={{ inputLabel: { shrink: true } }}
              label={rpt.from}
              fullWidth
            />
            <TextField
              type="date"
              size="small"
              value={customTo}
              onChange={handleCustomTo}
              slotProps={{ inputLabel: { shrink: true } }}
              label={rpt.to}
              fullWidth
            />
          </Stack>
        )}
      </Stack>
    );
  }

  return (
    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems="center">
      <ToggleButtonGroup
        value={value.label}
        exclusive
        onChange={handlePreset}
        size="small"
      >
        <ToggleButton value="this_week">{rpt.thisWeek}</ToggleButton>
        <ToggleButton value="this_month">{rpt.thisMonth}</ToggleButton>
        <ToggleButton value="last_month">{rpt.lastMonth}</ToggleButton>
        <ToggleButton value="this_quarter">{rpt.thisQuarter}</ToggleButton>
        <ToggleButton value="this_year">{rpt.thisYear}</ToggleButton>
        <ToggleButton value="custom">{rpt.custom}</ToggleButton>
      </ToggleButtonGroup>

      {value.label === 'custom' && (
        <Stack direction="row" spacing={1} alignItems="center">
          <TextField
            type="date"
            size="small"
            value={customFrom}
            onChange={handleCustomFrom}
            slotProps={{ inputLabel: { shrink: true } }}
            label={rpt.from}
            sx={{ width: 160 }}
          />
          <Box sx={{ px: 0.5 }}>—</Box>
          <TextField
            type="date"
            size="small"
            value={customTo}
            onChange={handleCustomTo}
            slotProps={{ inputLabel: { shrink: true } }}
            label={rpt.to}
            sx={{ width: 160 }}
          />
        </Stack>
      )}
    </Stack>
  );
}

// ===== Date range builders =====

export function buildDateRange(period: ReportPeriod): DateRange {
  const now = new Date();
  let from: Date;
  let to: Date = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59);

  switch (period) {
    case 'this_week': {
      const day = now.getDay();
      const diff = day === 0 ? 6 : day - 1; // Monday = start
      from = new Date(now);
      from.setDate(now.getDate() - diff);
      from.setHours(0, 0, 0, 0);
      break;
    }
    case 'this_month':
      from = new Date(now.getFullYear(), now.getMonth(), 1);
      break;
    case 'last_month':
      from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      to = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
      break;
    case 'this_quarter': {
      const q = Math.floor(now.getMonth() / 3);
      from = new Date(now.getFullYear(), q * 3, 1);
      break;
    }
    case 'this_year':
      from = new Date(now.getFullYear(), 0, 1);
      break;
    case 'custom':
    default:
      from = new Date(now.getFullYear(), now.getMonth(), 1);
      break;
  }

  return { from, to, label: period };
}
