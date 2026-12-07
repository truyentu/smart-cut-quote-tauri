/**
 * QuickPaymentDialog — 2-second deposit & receivables payment recorder
 * Used on both Dashboard QuoteGrid and Reports Tab 2 (Thu tiền & Công nợ).
 */

import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import type { PaymentMethod } from '@smart-cut/core/types/reporting';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n } from '../../i18n';

export interface QuickPaymentTarget {
  quoteId: string;
  quoteNumber: string;
  clientName: string;
  total: number;
  paidAmount: number;
  paymentMethod?: PaymentMethod | null;
  paymentNote?: string | null;
}

interface QuickPaymentDialogProps {
  open: boolean;
  target: QuickPaymentTarget | null;
  onClose: () => void;
  onSave: (payload: {
    quoteId: string;
    paidAmount: number;
    paymentMethod: PaymentMethod;
    paymentNote: string;
  }) => Promise<void> | void;
}

export default function QuickPaymentDialog({
  open,
  target,
  onClose,
  onSave,
}: QuickPaymentDialogProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';

  const [amount, setAmount] = useState<string>('0');
  const [method, setMethod] = useState<PaymentMethod>('bank_transfer');
  const [note, setNote] = useState<string>('');
  const [activePreset, setActivePreset] = useState<'0.3' | '0.5' | 'full' | 'custom'>('full');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !target) return;
    const defaultVal = target.paidAmount < target.total ? target.total : target.paidAmount;
    setAmount(String(Math.round(defaultVal)));
    setMethod(target.paymentMethod === 'cash' ? 'cash' : 'bank_transfer');
    setNote(target.paymentNote || '');
    setActivePreset(defaultVal >= target.total ? 'full' : 'custom');
    setSaving(false);
  }, [open, target]);

  if (!target) return null;

  const remainingBefore = Math.max(0, target.total - target.paidAmount);

  const applyPreset = (preset: '0.3' | '0.5' | 'full') => {
    setActivePreset(preset);
    const computed =
      preset === 'full' ? target.total : Math.round(target.total * Number(preset));
    setAmount(String(Math.round(computed)));
  };

  const handleSave = async () => {
    const parsed = Math.max(0, Number(amount) || 0);
    const clamped = target.total > 0 ? Math.min(target.total, parsed) : parsed;
    const todayStr = new Date().toLocaleDateString('vi-VN', {
      day: '2-digit',
      month: '2-digit',
    });
    const methodLabel =
      method === 'bank_transfer'
        ? isVi
          ? 'CK Ngân hàng'
          : 'Bank Transfer'
        : isVi
          ? 'Tiền mặt'
          : 'Cash';
    const autoNote =
      note.trim() ||
      (isVi
        ? `${todayStr}: Đã thu lũy kế ${Math.round(clamped).toLocaleString('en-US')}đ (${methodLabel})`
        : `${todayStr}: Collected ${Math.round(clamped).toLocaleString('en-US')} (${methodLabel})`);

    setSaving(true);
    try {
      await onSave({
        quoteId: target.quoteId,
        paidAmount: clamped,
        paymentMethod: method,
        paymentNote: autoNote,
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
      maxWidth="xs"
      fullWidth
      data-testid="mini-erp-payment-dialog"
    >
      <DialogTitle sx={{ pb: 1, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 1 }}>
        <Box>
          <Typography variant="subtitle1" fontWeight={700}>
            {isVi ? '💰 Ghi nhận Thu tiền / Đặt cọc' : '💰 Record Deposit / Payment'}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {target.quoteNumber} · {target.clientName}
          </Typography>
        </Box>
        <IconButton size="small" onClick={onClose} aria-label="Close">
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ pt: 1 }}>
        <Stack spacing={2}>
          {/* Order Financial Snapshot */}
          <Box
            sx={{
              p: 1.5,
              borderRadius: 2,
              bgcolor: '#f8fafc',
              border: '1px solid #e2e8f0',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <Stack spacing={0.5}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                <Typography variant="caption" color="text.secondary">
                  {isVi ? 'Tổng giá trị đơn:' : 'Order total:'}
                </Typography>
                <Typography variant="caption" fontWeight={700}>
                  {formatCurrency(target.total)}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                <Typography variant="caption" color="text.secondary">
                  {isVi ? 'Đã thu trước đó:' : 'Previously paid:'}
                </Typography>
                <Typography variant="caption" fontWeight={700} color="success.main">
                  {formatCurrency(target.paidAmount)}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem' }}>
                <Typography variant="caption" color="text.secondary">
                  {isVi ? 'Còn phải thu:' : 'Remaining debt:'}
                </Typography>
                <Typography variant="caption" fontWeight={700} color="warning.main">
                  {formatCurrency(remainingBefore)}
                </Typography>
              </Box>
              {target.paymentNote && (
                <>
                  <Divider sx={{ my: 0.5 }} />
                  <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.72rem' }}>
                    {isVi ? 'Lịch sử:' : 'History:'} {target.paymentNote}
                  </Typography>
                </>
              )}
            </Stack>
          </Box>

          {/* 1-Click Presets */}
          <Box>
            <Typography variant="caption" fontWeight={600} color="text.secondary" sx={{ display: 'block', mb: 0.75 }}>
              {isVi ? 'Chọn nhanh mức lũy kế khách đã thanh toán:' : 'Quick cumulative payment presets:'}
            </Typography>
            <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 1 }}>
              <Chip
                label={isVi ? 'Cọc 30%' : '30% Deposit'}
                clickable
                color={activePreset === '0.3' ? 'primary' : 'default'}
                variant={activePreset === '0.3' ? 'filled' : 'outlined'}
                onClick={() => applyPreset('0.3')}
                data-testid="payment-preset-30"
                sx={{ fontWeight: 600 }}
              />
              <Chip
                label={isVi ? 'Cọc 50%' : '50% Deposit'}
                clickable
                color={activePreset === '0.5' ? 'primary' : 'default'}
                variant={activePreset === '0.5' ? 'filled' : 'outlined'}
                onClick={() => applyPreset('0.5')}
                data-testid="payment-preset-50"
                sx={{ fontWeight: 600 }}
              />
              <Chip
                label={isVi ? 'Thu đủ 100%' : 'Paid 100%'}
                clickable
                color={activePreset === 'full' ? 'primary' : 'default'}
                variant={activePreset === 'full' ? 'filled' : 'outlined'}
                onClick={() => applyPreset('full')}
                data-testid="payment-preset-100"
                sx={{ fontWeight: 600 }}
              />
            </Box>
          </Box>

          {/* Amount + Method */}
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25}>
            <TextField
              label={isVi ? 'Tổng lũy kế đã thu (VNĐ)' : 'Cumulative Paid Amount'}
              type="number"
              size="small"
              fullWidth
              value={amount}
              onChange={(e) => {
                setAmount(e.target.value);
                setActivePreset('custom');
              }}
              inputProps={{ min: 0, step: 100000, 'data-testid': 'payment-amount-input' }}
            />
            <TextField
              select
              label={isVi ? 'Hình thức' : 'Method'}
              size="small"
              value={method}
              onChange={(e) => setMethod(e.target.value as PaymentMethod)}
              sx={{ minWidth: { sm: 172 }, flexShrink: 0 }}
              inputProps={{ 'data-testid': 'payment-method-select' }}
            >
              <MenuItem value="bank_transfer">
                {isVi ? 'CK Ngân hàng' : 'Bank Transfer'}
              </MenuItem>
              <MenuItem value="cash">{isVi ? 'Tiền mặt' : 'Cash'}</MenuItem>
            </TextField>
          </Stack>

          <TextField
            label={isVi ? 'Ghi chú đợt thu (tùy chọn)' : 'Payment note (optional)'}
            size="small"
            fullWidth
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              isVi
                ? 'VD: Đã nhận CK cọc 50% qua Vietcombank...'
                : 'e.g. Received 50% bank deposit...'
            }
          />
        </Stack>
      </DialogContent>

      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} color="inherit" disabled={saving}>
          {isVi ? 'Hủy' : 'Cancel'}
        </Button>
        <Button
          variant="contained"
          onClick={() => void handleSave()}
          disabled={saving}
          data-testid="payment-save-btn"
          sx={{ fontWeight: 700 }}
        >
          {isVi ? 'Lưu thanh toán ✓' : 'Save Payment ✓'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
