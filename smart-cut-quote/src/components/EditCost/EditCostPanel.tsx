/**
 * Edit Cost Panel
 *
 * Dialog component for viewing and editing detailed cost breakdowns.
 * Shows costs grouped by material type with per-item markup adjustments
 * and live profit estimation.
 */

import { useState, useEffect, useCallback } from 'react';
import {
  Box,
  Typography,
  TextField,
  Accordion,
  AccordionSummary,
  AccordionDetails,
  Chip,
  Divider,
  Slider,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  Table,
  TableBody,
  TableRow,
  TableCell,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import TrendingUpIcon from '@mui/icons-material/TrendingUp';
import CategoryIcon from '@mui/icons-material/Category';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import StraightenIcon from '@mui/icons-material/Straighten';
import { useQuoteStore } from '../../stores/quoteStore';
import {
  buildEditCostState,
  updateItemMarkup,
  updateItemBaseCost,
  updateOverallMarkup,
} from '../../services/editCostService';
import { EditCostState } from '../../types/quote';
import { formatCurrency } from '../../lib/formatCurrency';
import { useWebGuestMode } from '../../services/webGuestMode';

interface EditCostPanelProps {
  open: boolean;
  onClose: () => void;
  onApply?: (state: EditCostState) => void;
}

const categoryColors: Record<string, 'info' | 'warning' | 'success' | 'default' | 'error' | 'primary' | 'secondary'> = {
  material: 'info',
  cutting: 'warning',
  piercing: 'secondary',
  bending: 'secondary',
  operation: 'success',
  setup: 'primary',
  custom: 'default',
};

const categoryLabels: Record<string, string> = {
  material: 'Vật liệu',
  cutting: 'Gia công',
  piercing: 'Đâm',
  bending: 'Công chấn',
  operation: 'Công đoạn',
  setup: 'Setup',
  custom: 'Khác',
};

export default function EditCostPanel({ open, onClose, onApply }: EditCostPanelProps) {
  const guestRestricted = useWebGuestMode() !== 'none';
  const files = useQuoteStore((s) => s.files);
  const materialCostsByType = useQuoteStore((s) => s.materialCostsByType);
  const [editState, setEditState] = useState<EditCostState | null>(null);
  const [loading, setLoading] = useState(false);

  // Build initial state when dialog opens (never in Web Guest / PendingZalo mode)
  useEffect(() => {
    if (!guestRestricted && open && files.length > 0) {
      setLoading(true);
      buildEditCostState(files, materialCostsByType)
        .then(setEditState)
        .finally(() => setLoading(false));
    }
  }, [guestRestricted, open, files, materialCostsByType]);

  // Handle markup change on a line item
  const handleItemMarkupChange = useCallback(
    (itemId: string, newMarkup: number) => {
      if (!editState) return;
      setEditState(updateItemMarkup(editState, itemId, newMarkup));
    },
    [editState]
  );

  // Handle base cost override
  const handleItemBaseCostChange = useCallback(
    (itemId: string, newBaseCost: number) => {
      if (!editState) return;
      setEditState(updateItemBaseCost(editState, itemId, newBaseCost));
    },
    [editState]
  );

  // Handle overall markup change
  const handleOverallMarkupChange = useCallback(
    (newMarkup: number) => {
      if (!editState) return;
      setEditState(updateOverallMarkup(editState, newMarkup));
    },
    [editState]
  );

  // Apply changes
  const handleApply = useCallback(() => {
    if (editState && onApply) {
      onApply(editState);
    }
    onClose();
  }, [editState, onApply, onClose]);

  // Determine profit color
  const getProfitColor = (margin: number): 'success' | 'warning' | 'error' => {
    if (margin > 15) return 'success';
    if (margin > 5) return 'warning';
    return 'error';
  };

  if (guestRestricted) {
    return null;
  }

  if (!editState) {
    return (
      <Dialog
        open={open}
        onClose={onClose}
        maxWidth="md"
        fullWidth
        slotProps={{ paper: { 'data-testid': 'edit-cost-dialog' } as Record<string, unknown> }}
      >
        <DialogTitle>Edit Cost Breakdown</DialogTitle>
        <DialogContent>
          <Typography>{loading ? 'Loading...' : 'No cost data available. Run nesting & calculate cost first.'}</Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>Close</Button>
        </DialogActions>
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      slotProps={{ paper: { 'data-testid': 'edit-cost-dialog' } as Record<string, unknown> }}
    >
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
        <Typography variant="h6" component="span">
          Edit Cost Breakdown
        </Typography>
        <Chip
          icon={<TrendingUpIcon />}
          label={`Lợi nhuận: ${formatCurrency(editState.estimatedProfit)} (${editState.profitMargin.toFixed(1)}%)`}
          color={getProfitColor(editState.profitMargin)}
          size="small"
        />
      </DialogTitle>

      <DialogContent dividers>
        {/* Overall markup slider */}
        <Box sx={{ mb: 3, px: 1 }}>
          <Typography variant="subtitle2" gutterBottom>
            Overall Price Markup: {editState.overallMarkup}%
          </Typography>
          <Slider
            value={editState.overallMarkup}
            onChange={(_, v) => handleOverallMarkupChange(v as number)}
            min={0}
            max={100}
            step={1}
            valueLabelDisplay="auto"
            valueLabelFormat={(v) => `${v}%`}
            marks={[
              { value: 0, label: '0%' },
              { value: 25, label: '25%' },
              { value: 50, label: '50%' },
              { value: 100, label: '100%' },
            ]}
          />
        </Box>

        <Divider sx={{ mb: 2 }} />

        {/* Cost groups */}
        {editState.groups.map((group) => (
          <Accordion key={group.groupKey} defaultExpanded>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Box
                sx={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  width: '100%',
                  mr: 2,
                  alignItems: 'center',
                }}
              >
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <CategoryIcon fontSize="small" color="action" />
                  <Typography fontWeight="bold">
                    {group.materialGroup} {group.grade} {group.thickness}mm
                  </Typography>
                </Box>
                <Typography color="primary" fontWeight="bold">
                  {formatCurrency(group.subtotal)}
                </Typography>
              </Box>
            </AccordionSummary>
            <AccordionDetails sx={{ p: 1, overflowX: 'auto' }}>
              <Table size="small" sx={{ minWidth: 520 }}>
                <TableBody>
                  {group.items.map((item) => (
                    <TableRow key={item.id} hover>
                      <TableCell sx={{ width: 92, pr: 0 }}>
                        <Chip
                          label={categoryLabels[item.category] || item.category}
                          size="small"
                          color={categoryColors[item.category] || 'default'}
                          icon={
                            item.category === 'material' ? (
                              <CategoryIcon />
                            ) : item.category === 'bending' ? (
                              <StraightenIcon />
                            ) : (
                              <ContentCutIcon />
                            )
                          }
                          sx={{ minWidth: 70 }}
                        />
                      </TableCell>
                      <TableCell sx={{ maxWidth: { xs: 140, sm: 190, md: 280 } }}>
                        <Typography variant="body2" noWrap title={item.label}>
                          {item.label}
                        </Typography>
                      </TableCell>
                      <TableCell sx={{ width: 120 }}>
                        {item.isEditable ? (
                          <TextField
                            value={item.baseCost}
                            onChange={(e) =>
                              handleItemBaseCostChange(item.id, Number(e.target.value) || 0)
                            }
                            type="number"
                            size="small"
                            variant="outlined"
                            sx={{ width: 110 }}
                            InputProps={{ sx: { fontSize: '0.8rem' } }}
                          />
                        ) : (
                          <Typography variant="body2" color="text.secondary">
                            {formatCurrency(item.baseCost)}
                          </Typography>
                        )}
                      </TableCell>
                      <TableCell sx={{ width: 90 }}>
                        {item.isEditable && (
                          <TextField
                            label="%"
                            type="number"
                            size="small"
                            value={item.markup}
                            onChange={(e) =>
                              handleItemMarkupChange(item.id, Number(e.target.value) || 0)
                            }
                            sx={{ width: 80 }}
                            InputProps={{ sx: { fontSize: '0.8rem' } }}
                          />
                        )}
                      </TableCell>
                      <TableCell sx={{ width: 110, textAlign: 'right' }}>
                        <Typography variant="body2" fontWeight="bold">
                          {formatCurrency(item.adjustedCost)}
                        </Typography>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </AccordionDetails>
          </Accordion>
        ))}

        <Divider sx={{ my: 2 }} />

        {/* Summary table */}
        <Table size="small">
          <TableBody>
            <TableRow>
              <TableCell>
                <Typography variant="body2">Tổng vật liệu:</Typography>
              </TableCell>
              <TableCell align="right">
                <Typography variant="body2">{formatCurrency(editState.totalMaterialCost)}</Typography>
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell>
                <Typography variant="body2">Tổng gia công:</Typography>
              </TableCell>
              <TableCell align="right">
                <Typography variant="body2">{formatCurrency(editState.totalFabricationCost)}</Typography>
              </TableCell>
            </TableRow>
            {(() => {
              const totalBend = editState.groups.reduce(
                (sum, g) =>
                  sum +
                  g.items
                    .filter((i) => i.category === 'bending')
                    .reduce((s, i) => s + i.adjustedCost, 0),
                0
              );
              if (totalBend <= 0) return null;
              return (
                <TableRow>
                  <TableCell sx={{ pl: 3 }}>
                    <Typography variant="caption" color="text.secondary">
                      ↳ Trong đó công chấn:
                    </Typography>
                  </TableCell>
                  <TableCell align="right">
                    <Typography variant="caption" color="secondary.main" fontWeight="bold">
                      {formatCurrency(totalBend)}
                    </Typography>
                  </TableCell>
                </TableRow>
              );
            })()}
            <TableRow>
              <TableCell>
                <Typography variant="subtitle1" fontWeight="bold">
                  Tổng chi phí:
                </Typography>
              </TableCell>
              <TableCell align="right">
                <Typography variant="subtitle1" fontWeight="bold" color="primary">
                  {formatCurrency(editState.totalCost)}
                </Typography>
              </TableCell>
            </TableRow>
            <TableRow>
              <TableCell>
                <Typography variant="body2">
                  Markup ({editState.overallMarkup}%):
                </Typography>
              </TableCell>
              <TableCell align="right">
                <Typography variant="body2">
                  +{formatCurrency(editState.totalCost * (editState.overallMarkup / 100))}
                </Typography>
              </TableCell>
            </TableRow>
            <TableRow
              sx={{
                bgcolor: getProfitColor(editState.profitMargin) === 'success'
                  ? 'success.light'
                  : getProfitColor(editState.profitMargin) === 'warning'
                    ? 'warning.light'
                    : 'error.light',
              }}
            >
              <TableCell>
                <Typography variant="subtitle1" fontWeight="bold">
                  Lợi nhuận ước tính:
                </Typography>
              </TableCell>
              <TableCell align="right">
                <Typography variant="subtitle1" fontWeight="bold">
                  {formatCurrency(editState.estimatedProfit)} ({editState.profitMargin.toFixed(1)}%)
                </Typography>
              </TableCell>
            </TableRow>
          </TableBody>
        </Table>
      </DialogContent>

      <DialogActions>
        <Button onClick={onClose} color="inherit">
          Hủy
        </Button>
        <Button variant="contained" onClick={handleApply}>
          Áp dụng
        </Button>
      </DialogActions>
    </Dialog>
  );
}
