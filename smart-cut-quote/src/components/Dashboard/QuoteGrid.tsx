/**
 * QuoteGrid Component
 * Displays quotes with Mini-ERP v1 1-tap workshop touchpoints:
 * - Direct Stage Picker Popover (jump directly across 6 shop stages, no blind +1 cycling)
 * - 1-click Delivery Due Date Popover
 * - 2-second Quick Payment / Deposit Recorder
 * - Subcontract / Rework Extra Cost Recorder
 */

import { useState } from 'react';
import {
  Card,
  CardContent,
  Typography,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Chip,
  Box,
  TextField,
  IconButton,
  InputAdornment,
  Tooltip,
  Menu,
  MenuItem,
  ListItemIcon,
  ListItemText,
  Button,
  Paper,
  Stack,
  Snackbar,
  Alert,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import RefreshIcon from '@mui/icons-material/Refresh';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CancelIcon from '@mui/icons-material/Cancel';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import VisibilityIcon from '@mui/icons-material/Visibility';
import SendIcon from '@mui/icons-material/Send';
import BuildIcon from '@mui/icons-material/Build';
import PaymentsIcon from '@mui/icons-material/Payments';
import { useNavigate } from 'react-router-dom';
import type { PaymentMethod, WorkshopStage } from '@smart-cut/core/types/reporting';
import {
  computeDeliveryBadge,
  formatShortVnd,
  getWorkshopStageMeta,
  resolveWorkshopStage,
} from '@smart-cut/core/services/miniErpHelpers';
import {
  recordQuotePayment,
  updateQuoteDeliveryDueDate,
  updateQuoteExtraCost,
  updateQuoteShopStage,
} from '../../services/database/quoteRepository';
import { formatCurrency } from '../../lib/formatCurrency';
import { DashboardQuote } from '../../data/mockData';
import { useQuoteStore } from '../../stores/quoteStore';
import type { QuoteStatus } from '../../types/quote';
import { useI18n } from '../../i18n';
import { openWebAuthModal, useWebGuestMode } from '../../services/webGuestMode';
import GuestLockedPriceBadge from '../SaaS/GuestLockedPriceBadge';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import StagePickerPopover from '../MiniErp/StagePickerPopover';
import DueDatePopover from '../MiniErp/DueDatePopover';
import QuickPaymentDialog, { type QuickPaymentTarget } from '../MiniErp/QuickPaymentDialog';
import ExtraCostDialog, { type ExtraCostTarget } from '../MiniErp/ExtraCostDialog';

interface QuoteGridProps {
  title: string;
  data: DashboardQuote[];
  readOnly?: boolean;
}

const STATUS_COLORS: Record<QuoteStatus, { color: string; bgColor: string }> = {
  draft: { color: '#64748b', bgColor: '#f1f5f9' },
  sent: { color: '#475569', bgColor: '#f8fafc' },
  accepted: { color: '#15803d', bgColor: 'rgba(22, 163, 74, 0.12)' },
  rejected: { color: '#dc2626', bgColor: 'rgba(220, 38, 38, 0.11)' },
};

export default function QuoteGrid({ title, data, readOnly = false }: QuoteGridProps) {
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const guestRestricted = useWebGuestMode() !== 'none';
  const { isMobile } = useResponsiveLayout();
  const navigate = useNavigate();

  const [searchTerm, setSearchTerm] = useState('');
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null);
  const [selectedQuoteId, setSelectedQuoteId] = useState<string | null>(null);

  // Mini-ERP Popover & Dialog state
  const [stageAnchorEl, setStageAnchorEl] = useState<HTMLElement | null>(null);
  const [stageTargetQuote, setStageTargetQuote] = useState<DashboardQuote | null>(null);
  const [dueAnchorEl, setDueAnchorEl] = useState<HTMLElement | null>(null);
  const [dueTargetQuote, setDueTargetQuote] = useState<DashboardQuote | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<QuickPaymentTarget | null>(null);
  const [extraTarget, setExtraTarget] = useState<ExtraCostTarget | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const savedQuotes = useQuoteStore((state) => state.savedQuotes);
  const updateQuoteStatus = useQuoteStore((state) => state.updateQuoteStatus);
  const deleteQuoteById = useQuoteStore((state) => state.deleteQuoteById);
  const loadAllSavedQuotes = useQuoteStore((state) => state.loadAllSavedQuotes);
  const loadQuoteForEditing = useQuoteStore((state) => state.loadQuoteForEditing);

  const partCountByQuoteId = new Map<string, number>(
    savedQuotes.map((q) => [q.id, q.files?.length || 0]),
  );

  const selectedQuote = selectedQuoteId
    ? data.find((q) => q.id === selectedQuoteId) || null
    : null;

  const handleRefresh = () => {
    setSearchTerm('');
    loadAllSavedQuotes();
  };

  const handleMenuOpen = (event: React.MouseEvent<HTMLElement>, quoteId: string) => {
    setAnchorEl(event.currentTarget);
    setSelectedQuoteId(quoteId);
  };

  const handleMenuClose = () => {
    setAnchorEl(null);
    setSelectedQuoteId(null);
  };

  const handleAccept = async () => {
    if (selectedQuoteId) {
      await updateQuoteStatus(selectedQuoteId, 'accepted');
      await loadAllSavedQuotes();
    }
    handleMenuClose();
  };

  const handleReject = async () => {
    if (selectedQuoteId) {
      await updateQuoteStatus(selectedQuoteId, 'rejected');
      await loadAllSavedQuotes();
    }
    handleMenuClose();
  };

  const handleResend = async () => {
    if (selectedQuoteId) {
      await updateQuoteStatus(selectedQuoteId, 'sent');
      await loadAllSavedQuotes();
    }
    handleMenuClose();
  };

  const handleDelete = async () => {
    if (selectedQuoteId && confirm(t.dashboard.confirmDelete)) {
      await deleteQuoteById(selectedQuoteId);
    }
    handleMenuClose();
  };

  const handleEdit = async () => {
    if (selectedQuoteId) {
      try {
        await loadQuoteForEditing(selectedQuoteId);
        handleMenuClose();
        navigate(readOnly ? '/summary' : '/client');
      } catch (error) {
        console.error('Failed to load quote for editing:', error);
        alert('Failed to load quote. Please try again.');
        handleMenuClose();
      }
    }
  };

  const handleSelectStage = async (stage: WorkshopStage) => {
    if (!stageTargetQuote) return;
    await updateQuoteShopStage(stageTargetQuote.id, stage);
    await loadAllSavedQuotes();
    const meta = getWorkshopStageMeta(stage);
    setToastMsg(
      isVi
        ? `🔧 Đơn ${stageTargetQuote.quoteNo} đã chuyển sang trạm: "${meta.labelVi}"`
        : `🔧 Order ${stageTargetQuote.quoteNo} moved to "${meta.labelEn}"`,
    );
  };

  const handleSelectDueDate = async (ymd: string | null) => {
    if (!dueTargetQuote) return;
    await updateQuoteDeliveryDueDate(dueTargetQuote.id, ymd);
    await loadAllSavedQuotes();
    setToastMsg(
      ymd
        ? isVi
          ? `📅 Đã cập nhật ngày hẹn giao đơn ${dueTargetQuote.quoteNo}: ${ymd}`
          : `📅 Updated due date for ${dueTargetQuote.quoteNo}: ${ymd}`
        : isVi
          ? `📅 Đã xóa ngày hẹn giao đơn ${dueTargetQuote.quoteNo}`
          : `📅 Cleared due date for ${dueTargetQuote.quoteNo}`,
    );
  };

  const openPaymentForQuote = (quote: DashboardQuote) => {
    if (readOnly) return;
    if (guestRestricted) {
      openWebAuthModal({ initialTab: 'register', reason: 'view_price' });
      return;
    }
    setPaymentTarget({
      quoteId: quote.id,
      quoteNumber: quote.quoteNo,
      clientName: quote.company || quote.clientName || (isVi ? 'Khách lẻ' : 'Client'),
      total: quote.amount,
      paidAmount: quote.paidAmount || 0,
      paymentMethod: quote.paymentMethod || null,
      paymentNote: quote.paymentNote || null,
    });
  };

  const openExtraCostForQuote = (quote: DashboardQuote) => {
    if (readOnly) return;
    if (guestRestricted) {
      openWebAuthModal({ initialTab: 'register', reason: 'view_price' });
      return;
    }
    setExtraTarget({
      quoteId: quote.id,
      quoteNumber: quote.quoteNo,
      clientName: quote.company || quote.clientName || (isVi ? 'Khách lẻ' : 'Client'),
      extraCost: quote.extraCost || 0,
      extraCostNote: quote.extraCostNote || null,
    });
  };

  const handleSavePayment = async (payload: {
    quoteId: string;
    paidAmount: number;
    paymentMethod: PaymentMethod;
    paymentNote: string;
  }) => {
    await recordQuotePayment(payload.quoteId, {
      paidAmount: payload.paidAmount,
      paymentMethod: payload.paymentMethod,
      paymentNote: payload.paymentNote,
    });
    await loadAllSavedQuotes();
    setToastMsg(
      isVi
        ? `💰 Đã cập nhật thanh toán lũy kế: ${formatCurrency(payload.paidAmount)}`
        : `💰 Updated cumulative payment: ${formatCurrency(payload.paidAmount)}`,
    );
  };

  const handleSaveExtraCost = async (payload: {
    quoteId: string;
    extraCost: number;
    extraCostNote: string;
  }) => {
    await updateQuoteExtraCost(payload.quoteId, {
      extraCost: payload.extraCost,
      extraCostNote: payload.extraCostNote,
    });
    await loadAllSavedQuotes();
    setToastMsg(
      isVi
        ? `🔧 Đã cập nhật chi phí phát sinh (${formatCurrency(payload.extraCost)}) — Báo cáo Lãi thực đã tự trừ!`
        : `🔧 Updated extra shop cost (${formatCurrency(payload.extraCost)})!`,
    );
  };

  const STATUS_LABELS: Record<QuoteStatus, string> = {
    draft: t.dashboard.statusDraft,
    sent: t.dashboard.statusSent,
    accepted: t.dashboard.statusAccepted,
    rejected: t.dashboard.statusRejected,
  };

  const getStatusChipStyle = (status: string) => {
    const colors = STATUS_COLORS[status as QuoteStatus] || STATUS_COLORS.draft;
    const label = STATUS_LABELS[status as QuoteStatus] || STATUS_LABELS.draft;
    return {
      label,
      sx: {
        backgroundColor: colors.bgColor,
        color: colors.color,
        fontWeight: 600,
      },
    };
  };

  const filteredData = data.filter((quote) => {
    const searchLower = searchTerm.toLowerCase();
    return (
      quote.quoteNo.toLowerCase().includes(searchLower) ||
      (quote.company || '').toLowerCase().includes(searchLower) ||
      (quote.clientName || '').toLowerCase().includes(searchLower) ||
      quote.createdBy.toLowerCase().includes(searchLower) ||
      quote.status.toLowerCase().includes(searchLower)
    );
  });

  const handleOpenQuoteDirect = async (quoteId: string) => {
    try {
      await loadQuoteForEditing(quoteId);
      navigate(readOnly ? '/summary' : '/upload');
    } catch (error) {
      console.error('Failed to load quote for editing:', error);
      alert('Failed to load quote. Please try again.');
    }
  };

  return (
    <Card sx={{ height: '100%', width: '100%', display: 'flex', flexDirection: 'column' }}>
      <CardContent sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', p: isMobile ? 1.5 : 2 }}>
        <Box
          sx={{
            display: 'flex',
            flexDirection: isMobile ? 'column' : 'row',
            justifyContent: 'space-between',
            alignItems: isMobile ? 'stretch' : 'center',
            gap: isMobile ? 1 : 0,
            mb: 2,
          }}
        >
          {!isMobile && <Typography variant="h6" fontWeight={700}>{title}</Typography>}
          <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', width: isMobile ? '100%' : 'auto' }}>
            <TextField
              size="small"
              placeholder={isVi ? 'Tìm báo giá, tên khách...' : 'Search...'}
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon fontSize="small" />
                  </InputAdornment>
                ),
              }}
              sx={{ width: isMobile ? '100%' : 220, flex: isMobile ? 1 : 'none' }}
            />
            <IconButton
              size="small"
              onClick={handleRefresh}
              title="Refresh"
              sx={isMobile ? { minWidth: 40, minHeight: 40 } : undefined}
            >
              <RefreshIcon />
            </IconButton>
          </Box>
        </Box>

        {isMobile ? (
          <Stack spacing={1.25} data-testid="quote-grid-mobile-cards">
            {filteredData.length === 0 ? (
              <Box sx={{ py: 3, textAlign: 'center' }}>
                <Typography variant="body2" color="text.secondary">
                  {isVi ? 'Chưa có báo giá nào' : 'No quotes yet'}
                </Typography>
              </Box>
            ) : (
              filteredData.map((quote) => {
                const statusChip = getStatusChipStyle(quote.status);
                const partCount = partCountByQuoteId.get(quote.id) ?? 0;
                const isAccepted = quote.status === 'accepted';
                const stage = resolveWorkshopStage(quote.shopStage, quote.productionStatus, quote.status);
                const stageMeta = getWorkshopStageMeta(stage);
                const dueBadge = computeDeliveryBadge(quote.deliveryDueDate, stage, isVi);
                const paidAmt = Math.max(0, quote.paidAmount || 0);
                const remaining = Math.max(0, quote.amount - paidAmt);
                const paidPct = quote.amount > 0 ? Math.round((paidAmt / quote.amount) * 100) : 0;

                return (
                  <Paper
                    key={quote.id}
                    variant="outlined"
                    data-testid={`quote-mobile-card-${quote.id}`}
                    sx={{
                      p: 1.5,
                      borderRadius: 2.5,
                      borderColor: '#E2E8F0',
                      bgcolor: '#FFFFFF',
                    }}
                  >
                    <Box sx={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 1 }}>
                      <Box
                        onClick={() => void handleOpenQuoteDirect(quote.id)}
                        sx={{ minWidth: 0, flex: 1, cursor: 'pointer' }}
                      >
                        <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#0F172A' }} noWrap>
                          {quote.company || quote.clientName || (isVi ? 'Khách lẻ' : 'Walk-in Client')}
                        </Typography>
                        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                          {quote.quoteNo} • {quote.date}
                          {partCount > 0 ? ` • ${partCount} ${isVi ? 'chi tiết' : 'parts'}` : ''}
                        </Typography>
                      </Box>
                      <IconButton
                        size="small"
                        aria-label={t.dashboard.moreActions}
                        onClick={(e) => handleMenuOpen(e, quote.id)}
                        sx={{ minWidth: 36, minHeight: 36, mt: -0.5, mr: -0.5 }}
                      >
                        <MoreVertIcon fontSize="small" />
                      </IconButton>
                    </Box>

                    {/* Mobile Mini-ERP 1-Tap Chips for Accepted Orders */}
                    {isAccepted && (
                      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.75, mt: 1 }}>
                        <Chip
                          size="small"
                          clickable={!readOnly}
                          label={`${isVi ? stageMeta.labelVi : stageMeta.labelEn} ▾`}
                          onClick={(e) => {
                            if (readOnly) return;
                            setStageAnchorEl(e.currentTarget);
                            setStageTargetQuote(quote);
                          }}
                          sx={{
                            height: 26,
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            bgcolor: stageMeta.bgColor,
                            color: stageMeta.textColor,
                          }}
                        />
                        <Chip
                          size="small"
                          clickable={!readOnly}
                          label={dueBadge.label}
                          onClick={(e) => {
                            if (readOnly) return;
                            setDueAnchorEl(e.currentTarget);
                            setDueTargetQuote(quote);
                          }}
                          sx={{
                            height: 26,
                            fontSize: '0.72rem',
                            fontWeight: dueBadge.isLate ? 700 : 600,
                            bgcolor: dueBadge.isLate ? 'rgba(220,38,38,0.11)' : '#f1f5f9',
                            color: dueBadge.isLate ? '#dc2626' : '#475569',
                          }}
                        />
                        {!guestRestricted && (
                          <Chip
                            size="small"
                            clickable={!readOnly}
                            label={
                              remaining === 0 && quote.amount > 0
                                ? isVi
                                  ? '✓ Thu đủ 100%'
                                  : '✓ Paid 100%'
                                : isVi
                                  ? `Thu ${paidPct}% · Nợ ${formatShortVnd(remaining, true)}`
                                  : `Paid ${paidPct}%`
                            }
                            onClick={() => openPaymentForQuote(quote)}
                            sx={{
                              height: 26,
                              fontSize: '0.72rem',
                              fontWeight: 700,
                              bgcolor:
                                remaining === 0 && quote.amount > 0
                                  ? 'rgba(22,163,74,0.12)'
                                  : 'rgba(217,119,6,0.13)',
                              color:
                                remaining === 0 && quote.amount > 0 ? '#15803d' : '#b45309',
                            }}
                          />
                        )}
                      </Box>
                    )}

                    <Box
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        flexWrap: 'wrap',
                        gap: 1,
                        mt: 1.25,
                        pt: 1,
                        borderTop: '1px dashed #E2E8F0',
                      }}
                    >
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                        <Chip label={statusChip.label} size="small" sx={{ ...statusChip.sx, height: 24, fontSize: '0.72rem' }} />
                      </Box>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                        <Box sx={{ fontWeight: 800, fontSize: '0.9rem', color: '#0F172A' }}>
                          {guestRestricted ? (
                            <GuestLockedPriceBadge compact />
                          ) : (
                            formatCurrency(quote.amount)
                          )}
                        </Box>
                        <Button
                          size="small"
                          variant="outlined"
                          onClick={() => void handleOpenQuoteDirect(quote.id)}
                          sx={{ minHeight: 32, minWidth: 'auto', px: 1.25, borderRadius: 1.5, fontSize: '0.75rem', fontWeight: 700 }}
                        >
                          {readOnly ? (isVi ? 'Xem' : 'View') : (isVi ? 'Mở' : 'Open')}
                        </Button>
                      </Box>
                    </Box>
                  </Paper>
                );
              })
            )}
          </Stack>
        ) : (
          <TableContainer sx={{ flexGrow: 1, overflowX: 'auto' }}>
            <Table
              size="small"
              sx={{
                '& th, & td': {
                  px: { xs: 0.75, md: 0.9 },
                  py: 0.85,
                },
                '& th:first-of-type, & td:first-of-type': { pl: 1.5 },
                '& th:last-of-type, & td:last-of-type': { pr: 1 },
              }}
            >
              <TableHead>
                <TableRow sx={{ '& th': { whiteSpace: 'nowrap', fontWeight: 700, color: '#64748b', bgcolor: '#f8fafc', fontSize: '0.75rem' } }}>
                  <TableCell>{t.dashboard.quoteNo}</TableCell>
                  <TableCell>{t.dashboard.company}</TableCell>
                  <TableCell align="right">{t.dashboard.amount}</TableCell>
                  <TableCell align="center">{t.dashboard.status}</TableCell>
                  <TableCell>{isVi ? 'Trạm SX' : 'Shop Stage'}</TableCell>
                  <TableCell>{isVi ? 'Hẹn giao' : 'Due Date'}</TableCell>
                  <TableCell>{isVi ? 'Thu / Nợ' : 'Payment'}</TableCell>
                  <TableCell align="center">{t.common.actions}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredData.map((quote) => {
                  const statusChip = getStatusChipStyle(quote.status);
                  const isAccepted = quote.status === 'accepted';
                  const showAcceptReject = !readOnly && quote.status === 'sent';
                  const stage = resolveWorkshopStage(quote.shopStage, quote.productionStatus, quote.status);
                  const stageMeta = getWorkshopStageMeta(stage);
                  const dueBadge = computeDeliveryBadge(quote.deliveryDueDate, stage, isVi);
                  const paidAmt = Math.max(0, quote.paidAmount || 0);
                  const remaining = Math.max(0, quote.amount - paidAmt);
                  const paidPct = quote.amount > 0 ? Math.round((paidAmt / quote.amount) * 100) : 0;
                  const extraCost = Math.max(0, quote.extraCost || 0);

                  return (
                    <TableRow
                      key={quote.id}
                      hover
                      data-testid={`quote-row-${quote.id}`}
                      sx={{ '&:last-child td, &:last-child th': { border: 0 } }}
                    >
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        <Typography variant="body2" fontWeight={700} color="primary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                          {quote.quoteNo}
                        </Typography>
                        <Typography variant="caption" color="text.secondary">
                          {quote.date}
                        </Typography>
                      </TableCell>
                      <TableCell>
                        <Box
                          sx={{
                            maxWidth: 140,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            fontWeight: 600,
                            fontSize: '0.8rem',
                          }}
                          title={quote.company || quote.clientName}
                        >
                          {quote.company || quote.clientName || (isVi ? 'Khách lẻ' : 'Client')}
                        </Box>
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap', fontWeight: 700, fontSize: '0.8rem', fontVariantNumeric: 'tabular-nums' }}>
                        {guestRestricted ? (
                          <GuestLockedPriceBadge compact />
                        ) : (
                          formatCurrency(quote.amount)
                        )}
                      </TableCell>
                      <TableCell align="center" sx={{ whiteSpace: 'nowrap' }}>
                        <Chip label={statusChip.label} size="small" sx={{ ...statusChip.sx, fontSize: '0.72rem', '& .MuiChip-label': { px: 0.9 } }} />
                      </TableCell>

                      {/* 1-Tap Explicit Shop Stage Picker */}
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        {isAccepted ? (
                          <Chip
                            size="small"
                            clickable={!readOnly}
                            label={`${isVi ? stageMeta.labelVi : stageMeta.labelEn} ▾`}
                            onClick={(e) => {
                              if (readOnly) return;
                              setStageAnchorEl(e.currentTarget);
                              setStageTargetQuote(quote);
                            }}
                            data-testid={`quote-stage-btn-${quote.id}`}
                            sx={{
                              fontWeight: 700,
                              fontSize: '0.71rem',
                              bgcolor: stageMeta.bgColor,
                              color: stageMeta.textColor,
                              '& .MuiChip-label': { px: 0.9 },
                            }}
                          />
                        ) : (
                          <Typography variant="caption" color="text.disabled">—</Typography>
                        )}
                      </TableCell>

                      {/* 1-Tap Delivery Due Date Picker */}
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        {isAccepted ? (
                          <Chip
                            size="small"
                            clickable={!readOnly}
                            label={dueBadge.isDone ? dueBadge.label : `${dueBadge.label} ✎`}
                            onClick={(e) => {
                              if (readOnly) return;
                              setDueAnchorEl(e.currentTarget);
                              setDueTargetQuote(quote);
                            }}
                            data-testid={`quote-due-btn-${quote.id}`}
                            sx={{
                              fontWeight: dueBadge.isLate ? 700 : 600,
                              fontSize: '0.71rem',
                              '& .MuiChip-label': { px: 0.85 },
                              bgcolor: dueBadge.isLate
                                ? 'rgba(220,38,38,0.11)'
                                : dueBadge.isDone
                                  ? 'rgba(22,163,74,0.12)'
                                  : '#f1f5f9',
                              color: dueBadge.isLate
                                ? '#dc2626'
                                : dueBadge.isDone
                                  ? '#15803d'
                                  : '#475569',
                            }}
                          />
                        ) : (
                          <Typography variant="caption" color="text.disabled">—</Typography>
                        )}
                      </TableCell>

                      {/* 1-Tap Payment / Debt Status */}
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        {isAccepted ? (
                          guestRestricted ? (
                            <GuestLockedPriceBadge compact reason="view_price" />
                          ) : (
                            <Chip
                              size="small"
                              clickable={!readOnly}
                              label={
                                remaining === 0 && quote.amount > 0
                                  ? isVi
                                    ? '✓ Đủ 100%'
                                    : '✓ Paid 100%'
                                  : isVi
                                    ? `Cọc ${paidPct}% · Nợ ${formatShortVnd(remaining, true)} ✎`
                                    : `Paid ${paidPct}% · Due ${formatShortVnd(remaining, false)}`
                              }
                              onClick={() => openPaymentForQuote(quote)}
                              data-testid={`quote-payment-btn-${quote.id}`}
                              sx={{
                                fontWeight: 700,
                                fontSize: '0.71rem',
                                fontVariantNumeric: 'tabular-nums',
                                '& .MuiChip-label': { px: 0.85 },
                                bgcolor:
                                  remaining === 0 && quote.amount > 0
                                    ? 'rgba(22,163,74,0.12)'
                                    : 'rgba(217,119,6,0.13)',
                                color:
                                  remaining === 0 && quote.amount > 0 ? '#15803d' : '#b45309',
                              }}
                            />
                          )
                        ) : (
                          <Typography variant="caption" color="text.disabled">—</Typography>
                        )}
                      </TableCell>

                      {/* Actions */}
                      <TableCell align="center" sx={{ whiteSpace: 'nowrap' }}>
                        <Box sx={{ display: 'inline-flex', gap: 0.25, alignItems: 'center' }}>
                          {showAcceptReject && (
                            <>
                              <Tooltip title={t.dashboard.acceptQuote}>
                                <IconButton
                                  size="small"
                                  color="success"
                                  onClick={async () => {
                                    await updateQuoteStatus(quote.id, 'accepted');
                                    await loadAllSavedQuotes();
                                  }}
                                >
                                  <CheckCircleIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                              <Tooltip title={t.dashboard.rejectQuote}>
                                <IconButton
                                  size="small"
                                  color="error"
                                  onClick={async () => {
                                    await updateQuoteStatus(quote.id, 'rejected');
                                    await loadAllSavedQuotes();
                                  }}
                                >
                                  <CancelIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            </>
                          )}

                          {isAccepted && !readOnly && !guestRestricted && (
                            <Tooltip
                              title={
                                extraCost > 0
                                  ? isVi
                                    ? `Phát sinh: ${formatCurrency(extraCost)} — Bấm để sửa`
                                    : `Extra cost: ${formatCurrency(extraCost)}`
                                  : isVi
                                    ? 'Ghi chi phí sơn/mạ ngoài hoặc cắt bù hỏng'
                                    : 'Record subcontract / rework cost'
                              }
                            >
                              <IconButton
                                size="small"
                                color={extraCost > 0 ? 'warning' : 'default'}
                                onClick={() => openExtraCostForQuote(quote)}
                                data-testid={`quote-extra-cost-btn-${quote.id}`}
                              >
                                <BuildIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          )}

                          <Tooltip title={t.dashboard.moreActions}>
                            <IconButton size="small" onClick={(e) => handleMenuOpen(e, quote.id)}>
                              <MoreVertIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </Box>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </CardContent>

      {/* Actions Menu */}
      <Menu
        anchorEl={anchorEl}
        open={Boolean(anchorEl)}
        onClose={handleMenuClose}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <MenuItem onClick={handleEdit}>
          <ListItemIcon>
            {readOnly ? <VisibilityIcon fontSize="small" color="primary" /> : <EditIcon fontSize="small" color="primary" />}
          </ListItemIcon>
          <ListItemText>{t.dashboard.editQuote}</ListItemText>
        </MenuItem>
        {!readOnly && selectedQuote?.status === 'accepted' && !guestRestricted && (
          <MenuItem
            onClick={() => {
              const target = selectedQuote;
              handleMenuClose();
              if (target) openPaymentForQuote(target);
            }}
          >
            <ListItemIcon>
              <PaymentsIcon fontSize="small" color="success" />
            </ListItemIcon>
            <ListItemText>{isVi ? 'Thu tiền / Đặt cọc' : 'Record Payment'}</ListItemText>
          </MenuItem>
        )}
        {!readOnly && selectedQuote?.status === 'accepted' && !guestRestricted && (
          <MenuItem
            onClick={() => {
              const target = selectedQuote;
              handleMenuClose();
              if (target) openExtraCostForQuote(target);
            }}
          >
            <ListItemIcon>
              <BuildIcon fontSize="small" color="warning" />
            </ListItemIcon>
            <ListItemText>{isVi ? 'Ghi chi phí sơn/làm lại' : 'Subcontract / Rework Cost'}</ListItemText>
          </MenuItem>
        )}
        {!readOnly && (
          <MenuItem onClick={handleAccept}>
            <ListItemIcon><CheckCircleIcon fontSize="small" color="success" /></ListItemIcon>
            <ListItemText>{t.dashboard.acceptQuote}</ListItemText>
          </MenuItem>
        )}
        {!readOnly && (
          <MenuItem onClick={handleReject}>
            <ListItemIcon><CancelIcon fontSize="small" color="error" /></ListItemIcon>
            <ListItemText>{t.dashboard.rejectQuote}</ListItemText>
          </MenuItem>
        )}
        {!readOnly && (
          <MenuItem onClick={handleResend}>
            <ListItemIcon><SendIcon fontSize="small" color="primary" /></ListItemIcon>
            <ListItemText>{t.dashboard.resendQuote}</ListItemText>
          </MenuItem>
        )}
        {!readOnly && (
          <MenuItem onClick={handleDelete}>
            <ListItemIcon><DeleteIcon fontSize="small" /></ListItemIcon>
            <ListItemText>{t.dashboard.deleteQuote}</ListItemText>
          </MenuItem>
        )}
      </Menu>

      {/* Mini-ERP Popovers & Dialogs */}
      <StagePickerPopover
        anchorEl={stageAnchorEl}
        currentStage={
          stageTargetQuote
            ? resolveWorkshopStage(
                stageTargetQuote.shopStage,
                stageTargetQuote.productionStatus,
                stageTargetQuote.status,
              )
            : 'waiting_cut'
        }
        onClose={() => {
          setStageAnchorEl(null);
          setStageTargetQuote(null);
        }}
        onSelect={(st) => void handleSelectStage(st)}
      />

      <DueDatePopover
        anchorEl={dueAnchorEl}
        currentDueDate={dueTargetQuote?.deliveryDueDate || null}
        onClose={() => {
          setDueAnchorEl(null);
          setDueTargetQuote(null);
        }}
        onSelectDate={(ymd) => void handleSelectDueDate(ymd)}
      />

      <QuickPaymentDialog
        open={Boolean(paymentTarget)}
        target={paymentTarget}
        onClose={() => setPaymentTarget(null)}
        onSave={handleSavePayment}
      />

      <ExtraCostDialog
        open={Boolean(extraTarget)}
        target={extraTarget}
        onClose={() => setExtraTarget(null)}
        onSave={handleSaveExtraCost}
      />

      <Snackbar
        open={Boolean(toastMsg)}
        autoHideDuration={3500}
        onClose={() => setToastMsg(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity="info" variant="filled" onClose={() => setToastMsg(null)}>
          {toastMsg}
        </Alert>
      </Snackbar>
    </Card>
  );
}
