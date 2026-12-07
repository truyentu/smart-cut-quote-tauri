/**
 * MonthlyOverheadDialog — 10-second setup for the 6 monthly workshop fixed operating costs.
 * Supports 1-click "Copy Previous Month" to eliminate repetitive data entry.
 */

import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Paper,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import type {
  WorkshopMonthlyExpense,
  WorkshopMonthlyExpenseInput,
} from '@smart-cut/core/types/reporting';
import { computeMonthlyExpenseTotal } from '@smart-cut/core/services/miniErpHelpers';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n } from '../../i18n';

interface MonthlyOverheadDialogProps {
  open: boolean;
  monthKey: string;
  initialExpense: WorkshopMonthlyExpense | null;
  onClose: () => void;
  onLoadPreviousMonth: (monthKey: string) => Promise<WorkshopMonthlyExpense | null>;
  onSave: (input: WorkshopMonthlyExpenseInput) => Promise<void> | void;
}

export default function MonthlyOverheadDialog({
  open,
  monthKey,
  initialExpense,
  onClose,
  onLoadPreviousMonth,
  onSave,
}: MonthlyOverheadDialogProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';

  const [rentCost, setRentCost] = useState('0');
  const [payrollCost, setPayrollCost] = useState('0');
  const [electricityCost, setElectricityCost] = useState('0');
  const [gasCost, setGasCost] = useState('0');
  const [consumablesCost, setConsumablesCost] = useState('0');
  const [machineLoanCost, setMachineLoanCost] = useState('0');
  const [copyFeedback, setCopyFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRentCost(String(Math.round(initialExpense?.rentCost || 0)));
    setPayrollCost(String(Math.round(initialExpense?.payrollCost || 0)));
    setElectricityCost(String(Math.round(initialExpense?.electricityCost || 0)));
    setGasCost(String(Math.round(initialExpense?.gasCost || 0)));
    setConsumablesCost(String(Math.round(initialExpense?.consumablesCost || 0)));
    setMachineLoanCost(String(Math.round(initialExpense?.machineLoanCost || 0)));
    setCopyFeedback(null);
    setSaving(false);
  }, [open, initialExpense, monthKey]);

  const totalPreview = computeMonthlyExpenseTotal({
    rentCost: Number(rentCost) || 0,
    payrollCost: Number(payrollCost) || 0,
    electricityCost: Number(electricityCost) || 0,
    gasCost: Number(gasCost) || 0,
    consumablesCost: Number(consumablesCost) || 0,
    machineLoanCost: Number(machineLoanCost) || 0,
  });

  const handleCopyPrevious = async () => {
    const prev = await onLoadPreviousMonth(monthKey);
    if (!prev) {
      setCopyFeedback(
        isVi
          ? 'Chưa có dữ liệu tháng trước để sao chép.'
          : 'No previous month overhead found.',
      );
      return;
    }
    setRentCost(String(Math.round(prev.rentCost)));
    setPayrollCost(String(Math.round(prev.payrollCost)));
    setElectricityCost(String(Math.round(prev.electricityCost)));
    setGasCost(String(Math.round(prev.gasCost)));
    setConsumablesCost(String(Math.round(prev.consumablesCost)));
    setMachineLoanCost(String(Math.round(prev.machineLoanCost)));
    setCopyFeedback(
      isVi
        ? `Đã sao chép định phí từ tháng ${prev.monthKey} (${formatCurrency(prev.totalOverhead)})!`
        : `Copied overhead from ${prev.monthKey} (${formatCurrency(prev.totalOverhead)})!`,
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave({
        monthKey,
        rentCost: Math.max(0, Number(rentCost) || 0),
        payrollCost: Math.max(0, Number(payrollCost) || 0),
        electricityCost: Math.max(0, Number(electricityCost) || 0),
        gasCost: Math.max(0, Number(gasCost) || 0),
        consumablesCost: Math.max(0, Number(consumablesCost) || 0),
        machineLoanCost: Math.max(0, Number(machineLoanCost) || 0),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="sm"
      fullWidth
      data-testid="mini-erp-overhead-dialog"
    >
      <DialogTitle sx={{ pb: 1, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 1 }}>
        <Box>
          <Typography variant="subtitle1" fontWeight={700}>
            {isVi
              ? `⚙ Chi phí Vận hành Xưởng (${monthKey})`
              : `⚙ Monthly Workshop Fixed Overhead (${monthKey})`}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {isVi
              ? 'Chỉ cần nhập 1 lần/tháng để tính chuẩn Điểm Hòa Vốn & Vạch Định Phí trên biểu đồ'
              : 'Enter once per month to calculate Break-Even & Net Profit automatically'}
          </Typography>
        </Box>
        <IconButton size="small" onClick={onClose} aria-label="Close">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ pt: 1 }}>
        <Stack spacing={2}>
          <Paper
            variant="outlined"
            sx={{
              px: 1.5,
              py: 1,
              borderRadius: 2,
              bgcolor: '#f0f7ff',
              borderColor: 'rgba(25,118,210,0.3)',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 1,
            }}
          >
            <Typography variant="caption" fontWeight={600}>
              {copyFeedback ||
                (isVi ? 'Tiết kiệm thời gian đầu tháng:' : 'Save time at month start:')}
            </Typography>
            <Button
              size="small"
              variant="outlined"
              startIcon={<ContentCopyIcon fontSize="small" />}
              onClick={() => void handleCopyPrevious()}
              data-testid="overhead-copy-prev-btn"
              sx={{ fontWeight: 700, textTransform: 'none' }}
            >
              {isVi ? 'Sao chép định phí tháng trước' : 'Copy previous month'}
            </Button>
          </Paper>

          <Box
            sx={{
              display: 'grid',
              gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, minmax(0, 1fr))' },
              gap: 1.5,
            }}
          >
            <TextField
              label={isVi ? '1. Thuê mặt bằng nhà xưởng' : '1. Workshop Rent'}
              type="number"
              size="small"
              value={rentCost}
              onChange={(e) => setRentCost(e.target.value)}
              inputProps={{ min: 0, step: 1000000, 'data-testid': 'overhead-rent-input' }}
            />
            <TextField
              label={isVi ? '2. Quỹ lương thợ & quản lý' : '2. Payroll & Staff'}
              type="number"
              size="small"
              value={payrollCost}
              onChange={(e) => setPayrollCost(e.target.value)}
              inputProps={{ min: 0, step: 1000000, 'data-testid': 'overhead-payroll-input' }}
            />
            <TextField
              label={isVi ? '3. Điện sản xuất 3 pha' : '3. 3-Phase Power'}
              type="number"
              size="small"
              value={electricityCost}
              onChange={(e) => setElectricityCost(e.target.value)}
              inputProps={{ min: 0, step: 500000, 'data-testid': 'overhead-power-input' }}
            />
            <TextField
              label={isVi ? '4. Khí cắt Nitơ lỏng / Oxy' : '4. N2 / O2 Assist Gas'}
              type="number"
              size="small"
              value={gasCost}
              onChange={(e) => setGasCost(e.target.value)}
              inputProps={{ min: 0, step: 500000, 'data-testid': 'overhead-gas-input' }}
            />
            <TextField
              label={isVi ? '5. Bép cắt, kính bảo vệ, phụ tùng' : '5. Nozzles, Lenses & Consumables'}
              type="number"
              size="small"
              value={consumablesCost}
              onChange={(e) => setConsumablesCost(e.target.value)}
              inputProps={{ min: 0, step: 500000, 'data-testid': 'overhead-consumables-input' }}
            />
            <TextField
              label={isVi ? '6. Trả góp / Khấu hao máy & Khác' : '6. Machine Lease / Depreciation'}
              type="number"
              size="small"
              value={machineLoanCost}
              onChange={(e) => setMachineLoanCost(e.target.value)}
              inputProps={{ min: 0, step: 1000000, 'data-testid': 'overhead-loan-input' }}
            />
          </Box>
        </Stack>
      </DialogContent>

      <DialogActions
        sx={{
          px: 3,
          pb: 2,
          pt: 1.5,
          borderTop: '1px solid #e2e8f0',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 1,
        }}
      >
        <Typography variant="body2" sx={{ fontVariantNumeric: 'tabular-nums' }}>
          {isVi ? 'Tổng định phí tháng: ' : 'Total Monthly Overhead: '}
          <Box component="strong" sx={{ color: 'primary.main' }} data-testid="overhead-sum-preview">
            {formatCurrency(totalPreview)}
          </Box>
        </Typography>
        <Stack direction="row" spacing={1}>
          <Button onClick={onClose} color="inherit" disabled={saving}>
            {isVi ? 'Đóng' : 'Close'}
          </Button>
          <Button
            variant="contained"
            onClick={() => void handleSave()}
            disabled={saving}
            data-testid="overhead-save-btn"
            sx={{ fontWeight: 700 }}
          >
            {isVi ? 'Lưu & Tính lại Hòa vốn' : 'Save & Recalculate'}
          </Button>
        </Stack>
      </DialogActions>
    </Dialog>
  );
}
