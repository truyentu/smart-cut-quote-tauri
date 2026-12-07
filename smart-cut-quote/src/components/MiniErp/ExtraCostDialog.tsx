/**
 * ExtraCostDialog — Record subcontracting (powder coating / galvanizing) or rework/scrap cost on an order.
 * Deducts directly from Real Gross Profit in Reports Tab 1 Watchlist.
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
  IconButton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import { useI18n } from '../../i18n';

export interface ExtraCostTarget {
  quoteId: string;
  quoteNumber: string;
  clientName: string;
  extraCost: number;
  extraCostNote?: string | null;
}

interface ExtraCostDialogProps {
  open: boolean;
  target: ExtraCostTarget | null;
  onClose: () => void;
  onSave: (payload: {
    quoteId: string;
    extraCost: number;
    extraCostNote: string;
  }) => Promise<void> | void;
}

const REASON_PRESETS_VI = [
  { icon: '🎨', label: 'Sơn tĩnh điện', value: 'Gửi sơn tĩnh điện ngoài' },
  { icon: '🛡', label: 'Mạ kẽm nóng', value: 'Thuê mạ kẽm nhúng nóng ngoài' },
  { icon: '⚠', label: 'Cắt bù làm lại', value: 'Cắt bù phôi hỏng / Chấn ngược vế' },
];

const REASON_PRESETS_EN = [
  { icon: '🎨', label: 'Powder Coat', value: 'Outsourced powder coating' },
  { icon: '🛡', label: 'Galvanizing', value: 'Outsourced hot-dip galvanizing' },
  { icon: '⚠', label: 'Scrap / Rework', value: 'Re-cut scrap sheet / bending rework' },
];

export default function ExtraCostDialog({
  open,
  target,
  onClose,
  onSave,
}: ExtraCostDialogProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';

  const [amount, setAmount] = useState('0');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !target) return;
    setAmount(String(Math.round(target.extraCost || 0)));
    setNote(target.extraCostNote || '');
    setSaving(false);
  }, [open, target]);

  if (!target) return null;

  const presets = isVi ? REASON_PRESETS_VI : REASON_PRESETS_EN;

  const handleSave = async () => {
    const safeAmount = Math.max(0, Number(amount) || 0);
    setSaving(true);
    try {
      await onSave({
        quoteId: target.quoteId,
        extraCost: safeAmount,
        extraCostNote:
          note.trim() ||
          (safeAmount > 0 ? (isVi ? 'Chi phí phát sinh ngoài' : 'Extra shop cost') : ''),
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
      data-testid="mini-erp-extra-cost-dialog"
    >
      <DialogTitle sx={{ pb: 1, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 1 }}>
        <Box>
          <Typography variant="subtitle1" fontWeight={700}>
            {isVi ? '🔧 Chi phí Thuê ngoài / Làm lại' : '🔧 Subcontract / Rework Cost'}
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
          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75 }}>
            {presets.map((p) => (
              <Chip
                key={p.label}
                label={`${p.icon} ${p.label}`}
                size="small"
                clickable
                variant={note === p.value ? 'filled' : 'outlined'}
                color={note === p.value ? 'primary' : 'default'}
                onClick={() => setNote(p.value)}
              />
            ))}
          </Box>

          <TextField
            label={isVi ? 'Tổng chi phí phát sinh thực tế (VNĐ)' : 'Actual extra cost'}
            type="number"
            size="small"
            fullWidth
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            inputProps={{ min: 0, step: 100000, 'data-testid': 'extra-cost-amount-input' }}
          />

          <TextField
            label={isVi ? 'Lý do / Ghi chú đối chiếu' : 'Reason / Notes'}
            size="small"
            fullWidth
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={
              isVi
                ? 'VD: Gửi sơn tĩnh điện nhám + cắt bù 1 tấm hỏng...'
                : 'e.g. Outsourced powder coat + 1 sheet re-cut...'
            }
            inputProps={{ 'data-testid': 'extra-cost-note-input' }}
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
          data-testid="extra-cost-save-btn"
          sx={{ fontWeight: 700 }}
        >
          {isVi ? 'Cập nhật Lãi thực' : 'Update Real Margin'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
