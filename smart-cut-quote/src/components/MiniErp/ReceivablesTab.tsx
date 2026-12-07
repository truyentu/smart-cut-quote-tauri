/**
 * Tab 2 — Thu tiền & Công nợ (Cashflow & Receivables)
 * - True Group-By Client Debt Rollup + 1-click "💬 Copy Zalo" reconciliation + "📌 Nhắc việc" task creation
 * - Per-Order Payment Tracking Table with quick filters & 1-click "+ Thu tiền"
 */

import { useState } from 'react';
import {
  Box,
  Button,
  Card,
  Chip,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material';
import type {
  CustomerDebtSummary,
  MiniErpReport,
  OrderPaymentRow,
} from '@smart-cut/core/types/reporting';
import {
  formatShortVnd,
  getWorkshopStageMeta,
} from '@smart-cut/core/services/miniErpHelpers';
import { useI18n } from '../../i18n';
import { useWebGuestMode } from '../../services/webGuestMode';
import GuestLockedPriceBadge from '../SaaS/GuestLockedPriceBadge';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';

interface ReceivablesTabProps {
  report: MiniErpReport;
  onCopyPhone: (phone: string) => void;
  onCopyZaloDebt: (debt: CustomerDebtSummary) => void;
  onCreateDebtTask: (debt: CustomerDebtSummary) => Promise<void> | void;
  onOpenPayment: (order: OrderPaymentRow) => void;
}

type DebtFilter = 'all' | 'unpaid' | 'overdue' | 'paid';

function fmtNumOnly(val: number): string {
  return Math.round(Math.max(0, val)).toLocaleString('en-US');
}

export default function ReceivablesTab({
  report,
  onCopyPhone,
  onCopyZaloDebt,
  onCreateDebtTask,
  onOpenPayment,
}: ReceivablesTabProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const guestRestricted = useWebGuestMode() !== 'none';
  const { isMobile } = useResponsiveLayout();
  const [filter, setFilter] = useState<DebtFilter>('all');

  const { customerDebts, orderPayments } = report;

  const filteredOrders = orderPayments.filter((o) => {
    if (filter === 'unpaid') return o.remainingDebt > 0;
    if (filter === 'overdue') return o.remainingDebt > 0 && o.isOverdue;
    if (filter === 'paid') return o.remainingDebt <= 0;
    return true;
  });

  const filterOptions: Array<{ key: DebtFilter; label: string }> = [
    { key: 'all', label: isVi ? 'Tất cả' : 'All' },
    { key: 'unpaid', label: isVi ? 'Đang còn nợ' : 'Unpaid' },
    { key: 'overdue', label: isVi ? '⚠ Quá hạn thu' : '⚠ Overdue' },
    { key: 'paid', label: isVi ? '✓ Đã tất toán' : '✓ Settled' },
  ];

  return (
    <Stack spacing={isMobile ? 2 : 2.5} data-testid="mini-erp-tab-receivables">
      {/* 1. True Group-By Client Debt Rollup */}
      <Card elevation={0} sx={{ border: '1px solid #dde3ec', borderRadius: 2.5, overflow: 'hidden' }}>
        <Box
          sx={{
            px: 2,
            py: 1.5,
            borderBottom: '1px solid #dde3ec',
            bgcolor: '#fafbfc',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1,
          }}
        >
          <Box>
            <Typography variant="subtitle2" fontWeight={800}>
              {isVi ? 'Tổng hợp Công nợ Gom theo Khách hàng' : 'Customer Receivables Rollup (Grouped by Client)'}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {isVi
                ? 'Cộng dồn mọi đơn nợ gối đầu của từng khách · Bấm "💬 Copy Zalo" để lấy sẵn tin nhắn đối chiếu công nợ'
                : 'Aggregates all open orders per client · 1-click Zalo reconciliation copy & task pin'}
            </Typography>
          </Box>
          <Chip
            size="small"
            label={isVi ? 'Đơn vị tiền: VNĐ' : 'Currency'}
            sx={{ height: 22, fontSize: '0.7rem', fontWeight: 700, bgcolor: 'rgba(25,118,210,0.10)', color: '#1976d2' }}
          />
        </Box>

        {customerDebts.length === 0 ? (
          <Box sx={{ p: 4, textAlign: 'center' }}>
            <Typography variant="body2" fontWeight={700} color="success.main">
              {isVi
                ? '🎉 Tuyệt vời! Tất cả khách hàng đã thanh toán đủ 100%, không còn công nợ.'
                : '🎉 Great! All customers are settled with zero open receivables.'}
            </Typography>
          </Box>
        ) : isMobile ? (
          <Stack spacing={1.25} sx={{ p: 1.5 }}>
            {customerDebts.map((c) => (
              <Paper key={c.clientId} variant="outlined" sx={{ p: 1.25, borderRadius: 2 }}>
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" fontWeight={700} noWrap>
                      {c.clientName}
                    </Typography>
                    <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                      {c.orderCount} {isVi ? 'đơn nợ:' : 'orders:'} {c.orderNumbers.join(', ')}
                    </Typography>
                  </Box>
                  <Chip
                    size="small"
                    label={
                      c.isOverdue
                        ? isVi
                          ? `⚠ Quá hạn ${c.maxOverdueDays} ngày`
                          : `⚠ Overdue ${c.maxOverdueDays}d`
                        : isVi
                          ? 'Đã cọc · Đang SX'
                          : 'Deposit paid'
                    }
                    sx={{
                      height: 20,
                      fontSize: '0.66rem',
                      fontWeight: 700,
                      bgcolor: c.isOverdue ? 'rgba(220,38,38,0.11)' : 'rgba(217,119,6,0.13)',
                      color: c.isOverdue ? '#dc2626' : '#b45309',
                    }}
                  />
                </Box>

                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mt: 1, fontVariantNumeric: 'tabular-nums' }}>
                  <Typography variant="caption" color="text.secondary">
                    {isVi ? 'Tổng còn nợ:' : 'Total debt:'}
                  </Typography>
                  <Typography variant="subtitle2" fontWeight={800} color="error.main">
                    {guestRestricted ? <GuestLockedPriceBadge compact reason="view_price" /> : formatShortVnd(c.totalDebt, isVi)}
                  </Typography>
                </Box>

                <Stack direction="row" spacing={0.75} sx={{ mt: 1, flexWrap: 'wrap' }} useFlexGap>
                  {c.phone && (
                    <Button size="small" variant="outlined" onClick={() => onCopyPhone(c.phone)} sx={{ textTransform: 'none', fontSize: '0.72rem' }}>
                      📞 {c.phone}
                    </Button>
                  )}
                  <Button
                    size="small"
                    variant="outlined"
                    onClick={() => onCopyZaloDebt(c)}
                    sx={{ textTransform: 'none', fontSize: '0.72rem', fontWeight: 700 }}
                  >
                    💬 {isVi ? 'Copy Zalo' : 'Copy Zalo'}
                  </Button>
                  <Button
                    size="small"
                    variant="outlined"
                    color="inherit"
                    onClick={() => void onCreateDebtTask(c)}
                    sx={{ textTransform: 'none', fontSize: '0.72rem', fontWeight: 600 }}
                  >
                    📌 {isVi ? 'Nhắc việc' : 'Pin Task'}
                  </Button>
                </Stack>
              </Paper>
            ))}
          </Stack>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow sx={{ '& th': { whiteSpace: 'nowrap', fontWeight: 700, color: '#64748b', bgcolor: '#f8fafc', fontSize: '0.75rem' } }}>
                  <TableCell>{isVi ? 'Khách hàng & Số đơn nợ' : 'Client & Open Orders'}</TableCell>
                  <TableCell>{isVi ? 'SĐT Zalo' : 'Phone'}</TableCell>
                  <TableCell align="right">{isVi ? 'Tổng đặt' : 'Total Ordered'}</TableCell>
                  <TableCell align="right">{isVi ? 'Đã trả' : 'Paid'}</TableCell>
                  <TableCell align="right">{isVi ? 'Tổng còn nợ' : 'Open Debt'}</TableCell>
                  <TableCell>{isVi ? 'Tuổi nợ' : 'Aging'}</TableCell>
                  <TableCell align="right">{isVi ? 'Đòi nợ & Nhắc việc' : 'Actions'}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {customerDebts.map((c) => (
                  <TableRow key={c.clientId} data-testid={`customer-debt-row-${c.clientId}`}>
                    <TableCell>
                      <Typography variant="caption" fontWeight={700} sx={{ display: 'block' }}>
                        {c.clientName}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" sx={{ fontSize: '0.7rem', fontVariantNumeric: 'tabular-nums' }}>
                        {c.orderCount} {isVi ? 'đơn nợ:' : 'orders:'} {c.orderNumbers.join(', ')}
                      </Typography>
                    </TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      {c.phone ? (
                        <Button
                          size="small"
                          variant="outlined"
                          onClick={() => onCopyPhone(c.phone)}
                          sx={{ py: 0.25, px: 1, fontSize: '0.72rem', fontWeight: 600, fontVariantNumeric: 'tabular-nums', textTransform: 'none' }}
                        >
                          📞 {c.phone}
                        </Button>
                      ) : (
                        <Typography variant="caption" color="text.disabled">—</Typography>
                      )}
                    </TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                      {guestRestricted ? '•••' : fmtNumOnly(c.totalOrdered)}
                    </TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap', color: '#16a34a', fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                      {guestRestricted ? '•••' : fmtNumOnly(c.totalPaid)}
                    </TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap', color: '#dc2626', fontWeight: 800, fontVariantNumeric: 'tabular-nums' }}>
                      {guestRestricted ? <GuestLockedPriceBadge compact reason="view_price" /> : fmtNumOnly(c.totalDebt)}
                    </TableCell>
                    <TableCell sx={{ whiteSpace: 'nowrap' }}>
                      <Chip
                        size="small"
                        label={
                          c.isOverdue
                            ? isVi
                              ? `⚠ Quá hạn ${c.maxOverdueDays} ngày`
                              : `⚠ Overdue ${c.maxOverdueDays}d`
                            : isVi
                              ? 'Đã cọc · Đang SX'
                              : 'Active deposit'
                        }
                        sx={{
                          height: 22,
                          fontSize: '0.7rem',
                          fontWeight: 700,
                          bgcolor: c.isOverdue ? 'rgba(220,38,38,0.11)' : 'rgba(217,119,6,0.13)',
                          color: c.isOverdue ? '#dc2626' : '#b45309',
                        }}
                      />
                    </TableCell>
                    <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                      <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                        <Button
                          size="small"
                          variant="outlined"
                          onClick={() => onCopyZaloDebt(c)}
                          data-testid={`copy-zalo-debt-btn-${c.clientId}`}
                          sx={{ py: 0.25, px: 1, fontSize: '0.72rem', fontWeight: 700, textTransform: 'none', whiteSpace: 'nowrap' }}
                        >
                          💬 Copy Zalo
                        </Button>
                        <Button
                          size="small"
                          variant="outlined"
                          color="inherit"
                          onClick={() => void onCreateDebtTask(c)}
                          data-testid={`pin-debt-task-btn-${c.clientId}`}
                          sx={{ py: 0.25, px: 1, fontSize: '0.72rem', fontWeight: 600, textTransform: 'none', whiteSpace: 'nowrap' }}
                        >
                          📌 {isVi ? 'Nhắc việc' : 'Pin Task'}
                        </Button>
                      </Box>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Card>

      {/* 2. Per-Order Payment Tracking */}
      <Card elevation={0} sx={{ border: '1px solid #dde3ec', borderRadius: 2.5, overflow: 'hidden' }}>
        <Box
          sx={{
            px: 2,
            py: 1.5,
            borderBottom: '1px solid #dde3ec',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1,
          }}
        >
          <Typography variant="subtitle2" fontWeight={800}>
            {isVi ? 'Chi tiết Thu tiền từng Đơn hàng' : 'Per-Order Payment Tracking'}
          </Typography>
          <Stack direction="row" spacing={0.75} flexWrap="wrap" useFlexGap>
            {filterOptions.map((opt) => (
              <Chip
                key={opt.key}
                size="small"
                clickable
                label={opt.label}
                color={filter === opt.key ? 'primary' : 'default'}
                variant={filter === opt.key ? 'filled' : 'outlined'}
                onClick={() => setFilter(opt.key)}
                data-testid={`debt-filter-${opt.key}`}
                sx={{ fontWeight: filter === opt.key ? 700 : 500 }}
              />
            ))}
          </Stack>
        </Box>

        {filteredOrders.length === 0 ? (
          <Box sx={{ p: 4, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              {isVi ? 'Không có đơn hàng nào khớp bộ lọc hiện tại.' : 'No orders match this filter.'}
            </Typography>
          </Box>
        ) : isMobile ? (
          <Stack spacing={1.25} sx={{ p: 1.5 }}>
            {filteredOrders.map((o) => {
              const st = getWorkshopStageMeta(o.shopStage);
              return (
                <Paper key={o.quoteId} variant="outlined" sx={{ p: 1.25, borderRadius: 2 }}>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1 }}>
                    <Typography variant="caption" fontWeight={800} color="primary">
                      {o.quoteNumber}
                    </Typography>
                    <Chip
                      size="small"
                      label={isVi ? st.labelVi : st.labelEn}
                      sx={{ height: 20, fontSize: '0.66rem', fontWeight: 700, bgcolor: st.bgColor, color: st.textColor }}
                    />
                  </Box>
                  <Typography variant="body2" fontWeight={700} noWrap sx={{ mt: 0.25 }}>
                    {o.clientName}
                  </Typography>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mt: 1, pt: 1, borderTop: '1px dashed #e2e8f0', fontVariantNumeric: 'tabular-nums' }}>
                    <Box>
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                        {isVi ? 'Đã thu / Tổng:' : 'Paid / Total:'}{' '}
                        {guestRestricted ? '•••' : `${formatShortVnd(o.paidAmount, isVi)} / ${formatShortVnd(o.total, isVi)}`}
                      </Typography>
                      <Typography variant="caption" fontWeight={800} color={o.remainingDebt > 0 ? 'warning.main' : 'success.main'}>
                        {o.remainingDebt > 0
                          ? guestRestricted
                            ? '•••'
                            : `${isVi ? 'Còn nợ:' : 'Due:'} ${formatShortVnd(o.remainingDebt, isVi)}`
                          : isVi
                            ? '✓ Đã tất toán'
                            : '✓ Settled'}
                      </Typography>
                    </Box>
                    {o.remainingDebt > 0 && (
                      <Button
                        size="small"
                        variant="contained"
                        onClick={() => onOpenPayment(o)}
                        sx={{ textTransform: 'none', fontWeight: 700, fontSize: '0.74rem' }}
                      >
                        {isVi ? '+ Thu tiền' : '+ Collect'}
                      </Button>
                    )}
                  </Box>
                </Paper>
              );
            })}
          </Stack>
        ) : (
          <TableContainer>
            <Table size="small">
              <TableHead>
                <TableRow sx={{ '& th': { whiteSpace: 'nowrap', fontWeight: 700, color: '#64748b', bgcolor: '#f8fafc', fontSize: '0.75rem' } }}>
                  <TableCell>{isVi ? 'Số BG' : 'Quote #'}</TableCell>
                  <TableCell>{isVi ? 'Khách hàng' : 'Client'}</TableCell>
                  <TableCell>{isVi ? 'Tiến độ xưởng' : 'Shop Stage'}</TableCell>
                  <TableCell align="right">{isVi ? 'Tổng đơn' : 'Order Total'}</TableCell>
                  <TableCell align="right">{isVi ? 'Đã thu' : 'Paid'}</TableCell>
                  <TableCell align="right">{isVi ? 'Còn phải thu' : 'Remaining'}</TableCell>
                  <TableCell align="right">{isVi ? 'Thao tác 1 chạm' : 'Quick Action'}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {filteredOrders.map((o) => {
                  const st = getWorkshopStageMeta(o.shopStage);
                  return (
                    <TableRow key={o.quoteId} data-testid={`order-payment-row-${o.quoteId}`}>
                      <TableCell sx={{ fontWeight: 800, color: 'primary.main', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                        {o.quoteNumber}
                      </TableCell>
                      <TableCell sx={{ fontWeight: 600 }}>{o.clientName}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        <Chip
                          size="small"
                          label={isVi ? st.labelVi : st.labelEn}
                          sx={{ height: 22, fontSize: '0.7rem', fontWeight: 700, bgcolor: st.bgColor, color: st.textColor }}
                        />
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                        {guestRestricted ? '•••' : fmtNumOnly(o.total)}
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap', fontWeight: 700, color: '#16a34a', fontVariantNumeric: 'tabular-nums' }}>
                        {guestRestricted ? '•••' : fmtNumOnly(o.paidAmount)}
                      </TableCell>
                      <TableCell
                        align="right"
                        sx={{
                          whiteSpace: 'nowrap',
                          fontWeight: 800,
                          color: o.remainingDebt > 0 ? '#d97706' : 'text.secondary',
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {guestRestricted
                          ? <GuestLockedPriceBadge compact reason="view_price" />
                          : o.remainingDebt > 0
                            ? fmtNumOnly(o.remainingDebt)
                            : isVi
                              ? '0 (Đủ)'
                              : '0 (Paid)'}
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        {o.remainingDebt > 0 ? (
                          <Button
                            size="small"
                            variant="contained"
                            onClick={() => onOpenPayment(o)}
                            data-testid={`order-pay-btn-${o.quoteId}`}
                            sx={{ py: 0.35, px: 1.25, fontSize: '0.72rem', fontWeight: 700, textTransform: 'none' }}
                          >
                            {isVi ? '+ Thu tiền' : '+ Collect'}
                          </Button>
                        ) : (
                          <Typography variant="caption" fontWeight={800} color="success.main">
                            ✓ {isVi ? 'Tất toán' : 'Settled'}
                          </Typography>
                        )}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </TableContainer>
        )}
      </Card>
    </Stack>
  );
}
