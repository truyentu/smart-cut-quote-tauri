/**
 * Tab 1 — Tài chính & Hòa vốn (P&L)
 * - 4 Zero-Collision 3-tier KPI Cards (1080px & 360px clean)
 * - Break-Even Progress Meter
 * - 5-Month Gross Profit Bar Chart vs Dynamic Horizontal Dashed Break-Even Line
 * - Stage Revenue Breakdown
 * - Per-Order Estimated vs Actual Gross Profit Watchlist with inline "+ Phát sinh"
 */

import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  LinearProgress,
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
import type { JobMarginRow, MiniErpReport } from '@smart-cut/core/types/reporting';
import { formatShortVnd } from '@smart-cut/core/services/miniErpHelpers';
import { formatCurrency } from '../../lib/formatCurrency';
import { useI18n } from '../../i18n';
import { useWebGuestMode } from '../../services/webGuestMode';
import GuestLockedPriceBadge from '../SaaS/GuestLockedPriceBadge';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';

interface FinancePnlTabProps {
  report: MiniErpReport;
  onJumpToReceivables: () => void;
  onOpenOverheadDialog: () => void;
  onOpenExtraCost: (row: JobMarginRow) => void;
}

function fmtNumOnly(val: number): string {
  const sign = val < 0 ? '-' : '';
  return sign + Math.round(Math.abs(val)).toLocaleString('en-US');
}

export default function FinancePnlTab({
  report,
  onJumpToReceivables,
  onOpenOverheadDialog,
  onOpenExtraCost,
}: FinancePnlTabProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const guestRestricted = useWebGuestMode() !== 'none';
  const { isMobile } = useResponsiveLayout();

  const { kpis, fiveMonthTrend, stageRevenueBreakdown, jobWatchlist } = report;

  const isProfitable = kpis.netProfit >= 0;
  const breakEvenFillPct =
    kpis.monthlyOverhead > 0
      ? Math.min(100, Math.max(kpis.grossProfit > 0 ? 5 : 0, Math.round(kpis.breakEvenRatioPct)))
      : kpis.grossProfit > 0
        ? 100
        : 0;

  // Dynamic scale for 5-Month Bar Chart (shared baseline 0đ + horizontal dashed break-even line)
  const fixedTr = kpis.monthlyOverhead / 1_000_000;
  const maxGrossTr = Math.max(0, ...fiveMonthTrend.map((m) => Math.max(0, m.grossProfit / 1_000_000)));
  const hasAnyChartData = fixedTr > 0 || maxGrossTr > 0;
  const maxTrendTr = hasAnyChartData
    ? Math.max(0.5, fixedTr * 1.35, maxGrossTr * 1.28)
    : 10;
  const lineBottomPct =
    fixedTr > 0 ? Math.min(86, Math.max(16, (fixedTr / maxTrendTr) * 100)) : 0;
  // Place Break-Even pill on whichever side has more open space above the bar
  const firstBarTr = Math.max(0, (fiveMonthTrend[0]?.grossProfit || 0) / 1_000_000);
  const lastBarTr = Math.max(0, (fiveMonthTrend[fiveMonthTrend.length - 1]?.grossProfit || 0) / 1_000_000);
  const breakEvenPillOnLeft = lastBarTr >= firstBarTr;

  return (
    <Stack spacing={isMobile ? 2 : 2.5} data-testid="mini-erp-tab-pnl">
      {/* 4 Zero-Collision 3-Tier KPI Cards */}
      <Box
        data-testid="reports-kpi-grid"
        sx={{
          display: 'grid',
          gridTemplateColumns: {
            xs: 'minmax(0, 1fr)',
            sm: 'repeat(2, minmax(0, 1fr))',
            lg: 'repeat(4, minmax(0, 1fr))',
          },
          gap: isMobile ? 1.25 : 1.75,
        }}
      >
        {/* KPI 1: Revenue Split (Steel vs Fabrication) */}
        <Card elevation={0} sx={{ border: '1px solid #dde3ec', borderRadius: 2.5 }}>
          <CardContent sx={{ p: 1.75, '&:last-child': { pb: 1.75 }, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
              <Typography variant="caption" fontWeight={700} color="text.secondary" noWrap>
                {isVi ? 'Doanh thu Chốt' : 'Accepted Revenue'}
              </Typography>
              <Chip
                size="small"
                label={`${isVi ? 'Chốt' : 'Win'} ${kpis.conversionRate.toFixed(0)}%`}
                sx={{
                  height: 20,
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  bgcolor: 'rgba(25,118,210,0.10)',
                  color: '#1976d2',
                }}
              />
            </Box>

            <Typography
              variant="h6"
              component="div"
              fontWeight={800}
              noWrap
              data-testid="kpi-total-revenue"
              sx={{ fontVariantNumeric: 'tabular-nums', fontSize: '1.12rem' }}
            >
              {guestRestricted ? <GuestLockedPriceBadge compact reason="view_price" /> : formatCurrency(kpis.totalRevenue)}
            </Typography>

            <Box sx={{ pt: 0.75, borderTop: '1px solid #f1f5f9' }}>
              <Box sx={{ display: 'flex', height: 6, borderRadius: 99, overflow: 'hidden', bgcolor: '#f1f5f9', mb: 0.75 }}>
                <Box sx={{ width: `${kpis.steelSharePct}%`, bgcolor: '#64748b' }} />
                <Box sx={{ width: `${kpis.fabricationSharePct}%`, bgcolor: '#1976d2' }} />
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                <span>▪ {isVi ? 'Vật tư tôn:' : 'Steel:'}</span>
                <strong style={{ color: '#334155' }}>
                  {guestRestricted ? '•••' : `${formatShortVnd(kpis.steelRevenue, isVi)} (${kpis.steelSharePct}%)`}
                </strong>
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.7rem', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                <span>▪ {isVi ? 'Công gia công:' : 'Fabrication:'}</span>
                <strong style={{ color: '#1976d2' }}>
                  {guestRestricted ? '•••' : `${formatShortVnd(kpis.fabricationRevenue, isVi)} (${kpis.fabricationSharePct}%)`}
                </strong>
              </Box>
            </Box>
          </CardContent>
        </Card>

        {/* KPI 2: Cash Collected */}
        <Card elevation={0} sx={{ border: '1px solid #dde3ec', borderLeft: '3.5px solid #16a34a', borderRadius: 2.5 }}>
          <CardContent sx={{ p: 1.75, '&:last-child': { pb: 1.75 }, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
              <Typography variant="caption" fontWeight={700} color="text.secondary" noWrap>
                {isVi ? 'Thực thu về TK' : 'Cash Collected'}
              </Typography>
              <Chip
                size="small"
                label={guestRestricted ? '•••' : `${isVi ? 'Đạt' : ''} ${kpis.cashRatioPct.toFixed(0)}%`}
                sx={{
                  height: 20,
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  bgcolor: 'rgba(22,163,74,0.12)',
                  color: '#15803d',
                }}
              />
            </Box>

            <Typography
              variant="h6"
              component="div"
              fontWeight={800}
              noWrap
              data-testid="kpi-cash-collected"
              sx={{ color: '#16a34a', fontVariantNumeric: 'tabular-nums', fontSize: '1.12rem' }}
            >
              {guestRestricted ? <GuestLockedPriceBadge compact reason="view_price" /> : formatCurrency(kpis.cashCollected)}
            </Typography>

            <Box sx={{ pt: 0.75, borderTop: '1px solid #f1f5f9', fontSize: '0.7rem', color: 'text.secondary' }}>
              <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontSize: '0.7rem' }}>
                {isVi
                  ? `${kpis.paidInFullCount}/${kpis.acceptedQuotes} đơn tất toán · ${kpis.unpaidOrderCount} đơn còn nợ`
                  : `${kpis.paidInFullCount}/${kpis.acceptedQuotes} paid · ${kpis.unpaidOrderCount} open`}
              </Typography>
              <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontSize: '0.7rem' }}>
                {isVi ? 'Dòng tiền thật đã thu cọc/tất toán' : 'Actual cash deposits & settlements'}
              </Typography>
            </Box>
          </CardContent>
        </Card>

        {/* KPI 3: Accounts Receivable (Customer Debt) */}
        <Card elevation={0} sx={{ border: '1px solid #dde3ec', borderLeft: '3.5px solid #d97706', borderRadius: 2.5 }}>
          <CardContent sx={{ p: 1.75, '&:last-child': { pb: 1.75 }, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
              <Typography variant="caption" fontWeight={700} color="text.secondary" noWrap>
                {isVi ? 'Khách Còn nợ' : 'Receivables'}
              </Typography>
              <Chip
                size="small"
                label={
                  kpis.overdueClientCount > 0
                    ? isVi
                      ? `⚠ ${kpis.overdueClientCount} KH quá hạn`
                      : `⚠ ${kpis.overdueClientCount} overdue`
                    : isVi
                      ? '✓ Trong hạn'
                      : '✓ On track'
                }
                sx={{
                  height: 20,
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  bgcolor: kpis.overdueClientCount > 0 ? 'rgba(220,38,38,0.11)' : 'rgba(22,163,74,0.12)',
                  color: kpis.overdueClientCount > 0 ? '#dc2626' : '#15803d',
                }}
              />
            </Box>

            <Typography
              variant="h6"
              component="div"
              fontWeight={800}
              noWrap
              data-testid="kpi-total-receivable"
              sx={{ color: '#d97706', fontVariantNumeric: 'tabular-nums', fontSize: '1.12rem' }}
            >
              {guestRestricted ? <GuestLockedPriceBadge compact reason="view_price" /> : formatCurrency(kpis.totalReceivable)}
            </Typography>

            <Box sx={{ pt: 0.75, borderTop: '1px solid #f1f5f9' }}>
              <Button
                size="small"
                onClick={onJumpToReceivables}
                data-testid="kpi-jump-receivables-btn"
                sx={{ p: 0, minWidth: 0, textTransform: 'none', fontWeight: 700, fontSize: '0.74rem' }}
              >
                {isVi ? 'Xem công nợ & đòi Zalo →' : 'View debts & collect →'}
              </Button>
            </Box>
          </CardContent>
        </Card>

        {/* KPI 4: Net Workshop Profit */}
        <Card
          elevation={0}
          sx={{
            border: '1px solid #dde3ec',
            borderLeft: `3.5px solid ${isProfitable ? '#16a34a' : '#dc2626'}`,
            borderRadius: 2.5,
          }}
        >
          <CardContent sx={{ p: 1.75, '&:last-child': { pb: 1.75 }, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 1 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1 }}>
              <Typography variant="caption" fontWeight={700} color="text.secondary" noWrap>
                {isVi ? 'Lãi ròng Xưởng' : 'Net Workshop Profit'}
              </Typography>
              <Chip
                size="small"
                label={
                  guestRestricted
                    ? '•••'
                    : isProfitable
                      ? `${isVi ? 'Ròng' : 'Net'} +${kpis.netMarginPct.toFixed(1)}%`
                      : `${isVi ? 'Lỗ' : 'Loss'} ${kpis.netMarginPct.toFixed(1)}%`
                }
                sx={{
                  height: 20,
                  fontSize: '0.68rem',
                  fontWeight: 700,
                  bgcolor: isProfitable ? 'rgba(22,163,74,0.12)' : 'rgba(220,38,38,0.11)',
                  color: isProfitable ? '#15803d' : '#dc2626',
                }}
              />
            </Box>

            <Typography
              variant="h6"
              component="div"
              fontWeight={800}
              noWrap
              data-testid="kpi-net-profit"
              sx={{
                color: isProfitable ? '#16a34a' : '#dc2626',
                fontVariantNumeric: 'tabular-nums',
                fontSize: '1.12rem',
              }}
            >
              {guestRestricted ? (
                <GuestLockedPriceBadge compact reason="view_price" />
              ) : (
                `${kpis.netProfit > 0 ? '+' : ''}${formatCurrency(kpis.netProfit)}`
              )}
            </Typography>

            <Box sx={{ pt: 0.75, borderTop: '1px solid #f1f5f9', fontVariantNumeric: 'tabular-nums' }}>
              <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontSize: '0.7rem' }}>
                {guestRestricted
                  ? '•••'
                  : isVi
                    ? `Lãi gộp ${formatShortVnd(kpis.grossProfit, true)} − Định phí ${formatShortVnd(kpis.monthlyOverhead, true)}`
                    : `Gross ${formatShortVnd(kpis.grossProfit, false)} − Fixed ${formatShortVnd(kpis.monthlyOverhead, false)}`}
              </Typography>
              <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block', fontSize: '0.7rem' }}>
                {kpis.overheadConfigured
                  ? isVi
                    ? 'Ước tính sau trừ định phí xưởng'
                    : 'Estimated after workshop overhead'
                  : isVi
                    ? 'Chưa nhập định phí tháng (đang = 0đ)'
                    : 'Monthly overhead not set yet (0)'}
              </Typography>
            </Box>
          </CardContent>
        </Card>
      </Box>

      {/* Break-Even Progress Meter */}
      <Card elevation={0} sx={{ border: '1px solid #dde3ec', borderRadius: 2.5 }} data-testid="break-even-card">
        <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            justifyContent="space-between"
            alignItems={{ xs: 'flex-start', sm: 'center' }}
            spacing={1}
            sx={{ mb: 1.5 }}
          >
            <Box>
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
                <Typography variant="subtitle2" fontWeight={800}>
                  {isVi
                    ? `🎯 Đồng hồ Điểm Hòa Vốn Xưởng (${report.activeMonthKey})`
                    : `🎯 Workshop Break-Even Meter (${report.activeMonthKey})`}
                </Typography>
                {!guestRestricted && (
                  <Chip
                    size="small"
                    data-testid="break-even-status-pill"
                    label={
                      !kpis.overheadConfigured
                        ? isVi
                          ? '⚙ Bấm cài Định phí tháng để kích hoạt Hòa vốn'
                          : '⚙ Set monthly overhead to track break-even'
                        : kpis.grossProfit >= kpis.monthlyOverhead
                          ? isVi
                            ? `✓ Đạt ${kpis.breakEvenRatioPct.toFixed(0)}% — Vượt Hòa vốn +${formatShortVnd(kpis.grossProfit - kpis.monthlyOverhead, true)}`
                            : `✓ ${kpis.breakEvenRatioPct.toFixed(0)}% — Profit +${formatShortVnd(kpis.grossProfit - kpis.monthlyOverhead, false)}`
                          : isVi
                            ? `⏳ Đạt ${kpis.breakEvenRatioPct.toFixed(0)}% — Cần thêm ${formatShortVnd(kpis.monthlyOverhead - kpis.grossProfit, true)} lãi gộp`
                            : `⏳ ${kpis.breakEvenRatioPct.toFixed(0)}% — Need ${formatShortVnd(kpis.monthlyOverhead - kpis.grossProfit, false)} more`
                    }
                    sx={{
                      height: 22,
                      fontWeight: 700,
                      fontSize: '0.72rem',
                      bgcolor: !kpis.overheadConfigured
                        ? 'rgba(25,118,210,0.10)'
                        : kpis.grossProfit >= kpis.monthlyOverhead
                          ? 'rgba(22,163,74,0.12)'
                          : 'rgba(217,119,6,0.14)',
                      color: !kpis.overheadConfigured
                        ? '#1976d2'
                        : kpis.grossProfit >= kpis.monthlyOverhead
                          ? '#15803d'
                          : '#b45309',
                    }}
                  />
                )}
              </Stack>
              <Typography variant="caption" color="text.secondary">
                {isVi
                  ? 'So sánh Lãi gộp thực tế (Tổng đơn − Vốn tôn − Sơn ngoài/Làm lại) với Định phí vận hành tháng'
                  : 'Compares real gross margin (Revenue − Steel − Extra costs) against fixed monthly overhead'}
              </Typography>
            </Box>

            <Button
              size="small"
              variant="outlined"
              onClick={onOpenOverheadDialog}
              data-testid="break-even-edit-overhead-btn"
              sx={{ whiteSpace: 'nowrap', fontWeight: 700, textTransform: 'none', flexShrink: 0 }}
            >
              {isVi ? 'Chỉnh định phí tháng ⚙' : 'Edit Overhead ⚙'}
            </Button>
          </Stack>

          <LinearProgress
            variant="determinate"
            value={guestRestricted ? 0 : breakEvenFillPct}
            sx={{
              height: 12,
              borderRadius: 99,
              bgcolor: '#f1f5f9',
              '& .MuiLinearProgress-bar': {
                borderRadius: 99,
                bgcolor: kpis.grossProfit >= kpis.monthlyOverhead ? '#16a34a' : '#d97706',
              },
            }}
          />

          <Stack
            direction={{ xs: 'column', sm: 'row' }}
            justifyContent="space-between"
            spacing={0.5}
            sx={{ mt: 1, fontVariantNumeric: 'tabular-nums' }}
          >
            <Typography variant="caption" fontWeight={700}>
              {isVi ? 'Lãi gộp gia công tích lũy: ' : 'Accumulated Gross Profit: '}
              {guestRestricted ? '•••' : formatCurrency(kpis.grossProfit)}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {isVi ? 'Mốc hòa vốn (Định phí): ' : 'Break-Even Fixed Overhead: '}
              {guestRestricted ? '•••' : formatCurrency(kpis.monthlyOverhead)}
            </Typography>
          </Stack>
        </CardContent>
      </Card>

      {/* Charts Row: 5-Month Bar Chart vs Break-Even Line (7 cols) + Stage Revenue Breakdown (5 cols) */}
      <Box
        sx={{
          display: 'grid',
          gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: '7fr 5fr' },
          gap: isMobile ? 2 : 2.5,
        }}
      >
        {/* Left: 5-Month Gross Profit vs Break-Even Reference Line */}
        <Card elevation={0} sx={{ border: '1px solid #dde3ec', borderRadius: 2.5 }}>
          <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
            <Stack
              direction={{ xs: 'column', sm: 'row' }}
              justifyContent="space-between"
              alignItems={{ xs: 'flex-start', sm: 'flex-start' }}
              spacing={1}
              sx={{ mb: 1.5 }}
            >
              <Box>
                <Typography variant="subtitle2" fontWeight={800}>
                  {isVi
                    ? 'Lãi gộp Gia công 5 tháng so với Vạch Hòa Vốn'
                    : '5-Month Gross Profit vs Break-Even Line'}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {isVi
                    ? 'Cột chung gốc 0đ giúp nhận ra ngay tháng nào hụt Định phí (màu cam), tháng nào vượt Hòa vốn'
                    : 'Shared zero-baseline bars make under/over break-even months obvious at a glance'}
                </Typography>
              </Box>
              <Stack direction="row" spacing={1.25} sx={{ fontSize: '0.68rem', color: 'text.secondary', flexShrink: 0 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <Box sx={{ width: 9, height: 9, borderRadius: 0.5, bgcolor: '#1976d2' }} />
                  <span>{isVi ? 'Vượt' : 'Profit'}</span>
                </Box>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <Box sx={{ width: 9, height: 9, borderRadius: 0.5, bgcolor: '#f59e0b' }} />
                  <span>{isVi ? 'Hụt' : 'Under'}</span>
                </Box>
                <Box sx={{ color: '#dc2626', fontWeight: 700 }}>--- {isVi ? 'Định phí' : 'Fixed'}</Box>
              </Stack>
            </Stack>

            {guestRestricted ? (
              <Box sx={{ py: 5, textAlign: 'center' }}>
                <GuestLockedPriceBadge reason="view_price" />
              </Box>
            ) : (
              <Box sx={{ pt: 1.5, px: 0.5 }}>
                <Box
                  data-testid="five-month-chart"
                  sx={{
                    position: 'relative',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                    gap: 1.25,
                    alignItems: 'end',
                    height: 172,
                    borderBottom: '1px solid #dde3ec',
                  }}
                >
                  {/* Dynamic Horizontal Dashed Break-Even Threshold Line */}
                  {fixedTr > 0 && (
                    <Box
                      data-testid="chart-break-even-line"
                      sx={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        bottom: `${lineBottomPct.toFixed(1)}%`,
                        borderTop: '2px dashed rgba(220, 38, 38, 0.72)',
                        zIndex: 10,
                        pointerEvents: 'none',
                        display: 'flex',
                        justifyContent: breakEvenPillOnLeft ? 'flex-start' : 'flex-end',
                      }}
                    >
                      <Box
                        component="span"
                        sx={{
                          mt: '-22px',
                          mx: 0.5,
                          px: 0.75,
                          py: 0.15,
                          borderRadius: 1,
                          fontSize: '0.66rem',
                          fontWeight: 700,
                          fontVariantNumeric: 'tabular-nums',
                          bgcolor: '#fef2f2',
                          color: '#dc2626',
                          border: '1px solid rgba(220,38,38,0.28)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {isVi
                          ? `Hòa vốn: ${formatShortVnd(kpis.monthlyOverhead, true)}`
                          : `BE: ${formatShortVnd(kpis.monthlyOverhead, false)}`}
                      </Box>
                    </Box>
                  )}

                  {fiveMonthTrend.map((m) => {
                    const grossTr = Math.max(0, m.grossProfit) / 1_000_000;
                    const barHeightPct =
                      grossTr > 0 ? Math.max(8, Math.min(94, (grossTr / maxTrendTr) * 100)) : 4;
                    const aboveBe = m.grossProfit >= m.fixedOverhead;
                    const barColor =
                      grossTr <= 0
                        ? '#e2e8f0'
                        : !aboveBe
                          ? '#f59e0b'
                          : m.isCurrent
                            ? '#16a34a'
                            : '#1976d2';
                    const textColor =
                      grossTr <= 0
                        ? '#94a3b8'
                        : !aboveBe
                          ? '#d97706'
                          : m.isCurrent
                            ? '#16a34a'
                            : '#1976d2';

                    return (
                      <Box
                        key={m.monthKey}
                        sx={{
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          justifyContent: 'flex-end',
                          height: '100%',
                          gap: 0.5,
                        }}
                      >
                        {/* Solid white halo at z-20 so the dashed line NEVER crosses the number */}
                        <Box
                          component="span"
                          sx={{
                            position: 'relative',
                            zIndex: 20,
                            px: 0.5,
                            borderRadius: 0.75,
                            bgcolor: 'rgba(255,255,255,0.92)',
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            color: textColor,
                            fontVariantNumeric: 'tabular-nums',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {grossTr > 0 ? `+${formatShortVnd(m.grossProfit, isVi)}` : '0'}
                        </Box>
                        <Box
                          sx={{
                            width: '100%',
                            maxWidth: 44,
                            height: `${barHeightPct.toFixed(1)}%`,
                            bgcolor: barColor,
                            borderTopLeftRadius: 5,
                            borderTopRightRadius: 5,
                            boxShadow: m.isCurrent
                              ? aboveBe
                                ? '0 0 0 2px rgba(22,163,74,0.28)'
                                : '0 0 0 2px rgba(245,158,11,0.32)'
                              : undefined,
                            transition: 'height 0.25s ease',
                          }}
                        />
                      </Box>
                    );
                  })}
                </Box>

                {/* X-Axis labels with total revenue & net delta */}
                <Box
                  sx={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(5, minmax(0, 1fr))',
                    gap: 1,
                    pt: 1,
                    textAlign: 'center',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {fiveMonthTrend.map((m) => (
                    <Box key={m.monthKey} sx={{ minWidth: 0 }}>
                      <Typography
                        variant="caption"
                        fontWeight={m.isCurrent ? 800 : 600}
                        color={m.isCurrent ? 'text.primary' : 'text.secondary'}
                        noWrap
                        sx={{ display: 'block', fontSize: '0.72rem' }}
                      >
                        {m.shortLabel}
                        {m.isCurrent ? (isVi ? ' (Nay)' : ' (Now)') : ''}
                      </Typography>
                      <Typography
                        variant="caption"
                        noWrap
                        sx={{
                          display: 'block',
                          fontSize: '0.65rem',
                          color: m.netProfit < 0 && m.revenue > 0 ? '#d97706' : 'text.secondary',
                        }}
                      >
                        {isVi ? 'DT' : 'Rev'} {formatShortVnd(m.revenue, isVi)}
                      </Typography>
                    </Box>
                  ))}
                </Box>
              </Box>
            )}
          </CardContent>
        </Card>

        {/* Right: Stage Revenue Structure Breakdown */}
        <Card elevation={0} sx={{ border: '1px solid #dde3ec', borderRadius: 2.5 }}>
          <CardContent sx={{ p: 2, '&:last-child': { pb: 2 }, height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 1.5 }}>
            <Box>
              <Typography variant="subtitle2" fontWeight={800}>
                {isVi ? 'Cơ cấu Nguồn thu theo Công đoạn' : 'Revenue Mix by Process'}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
                {isVi ? 'Bóc tự động 100% từ chi tiết báo giá đã chốt' : 'Auto-decomposed from accepted quote details'}
              </Typography>

              <Stack spacing={1.5}>
                {stageRevenueBreakdown.map((item) => (
                  <Box key={item.key}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5, fontVariantNumeric: 'tabular-nums' }}>
                      <Typography variant="caption" fontWeight={600}>
                        {isVi ? item.labelVi : item.labelEn}
                      </Typography>
                      <Typography variant="caption" sx={{ whiteSpace: 'nowrap' }}>
                        <strong>{guestRestricted ? '•••' : formatShortVnd(item.amount, isVi)}</strong>{' '}
                        <Box component="span" color="text.secondary">
                          ({item.percentage.toFixed(1)}%)
                        </Box>
                      </Typography>
                    </Box>
                    <LinearProgress
                      variant="determinate"
                      value={Math.min(100, Math.max(0, item.percentage))}
                      sx={{
                        height: 7,
                        borderRadius: 99,
                        bgcolor: '#f1f5f9',
                        '& .MuiLinearProgress-bar': { bgcolor: item.color, borderRadius: 99 },
                      }}
                    />
                  </Box>
                ))}
              </Stack>
            </Box>

            <Box sx={{ pt: 1.25, borderTop: '1px solid #e2e8f0', fontVariantNumeric: 'tabular-nums' }}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 0.5 }}>
                <Typography variant="caption" color="text.secondary">
                  {isVi ? 'Đơn Khách tự cấp tôn (Thuần gia công):' : 'Customer-supplied material orders:'}
                </Typography>
                <Typography variant="caption" fontWeight={700} color="primary" sx={{ whiteSpace: 'nowrap' }}>
                  {report.customerSuppliedOrderCount} {isVi ? 'đơn' : 'orders'} ·{' '}
                  {guestRestricted ? '•••' : formatCurrency(report.customerSuppliedRevenue)}
                </Typography>
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Typography variant="caption" color="text.secondary">
                  {isVi ? 'Tổng phát sinh (Sơn ngoài / Làm lại):' : 'Total subcontract / rework leak:'}
                </Typography>
                <Typography variant="caption" fontWeight={700} color="warning.main" sx={{ whiteSpace: 'nowrap' }}>
                  {guestRestricted
                    ? '•••'
                    : kpis.totalExtraCost > 0
                      ? `-${formatCurrency(kpis.totalExtraCost)}`
                      : formatCurrency(0)}
                </Typography>
              </Box>
            </Box>
          </CardContent>
        </Card>
      </Box>

      {/* Job Margin Watchlist: Estimated vs Actual Gross Profit + Direct "+ Phát sinh" Button */}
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
              {isVi
                ? '🔍 Đối chiếu Lãi gộp Dự toán vs Thực tế từng Đơn'
                : '🔍 Job Margin Watchlist (Estimated vs Actual)'}
            </Typography>
            <Typography variant="caption" color="text.secondary">
              {isVi
                ? 'Phát hiện ngay đơn bị đội chi phí sơn/mạ ngoài hoặc cắt bù phôi hỏng'
                : 'Spot margin leaks from subcontracting or sheet re-cuts right away'}
            </Typography>
          </Box>
          <Chip
            size="small"
            label={isVi ? 'Đơn vị tiền: VNĐ' : 'Currency'}
            sx={{ height: 22, fontSize: '0.7rem', fontWeight: 700, bgcolor: 'rgba(217,119,6,0.12)', color: '#b45309' }}
          />
        </Box>

        {jobWatchlist.length === 0 ? (
          <Box sx={{ p: 4, textAlign: 'center' }}>
            <Typography variant="body2" color="text.secondary">
              {isVi
                ? 'Chưa có đơn hàng đã chốt (Accepted) trong kỳ đã chọn.'
                : 'No accepted orders in this period yet.'}
            </Typography>
          </Box>
        ) : isMobile ? (
          <Stack spacing={1.25} sx={{ p: 1.5 }}>
            {jobWatchlist.map((row) => (
              <Paper
                key={row.quoteId}
                variant="outlined"
                sx={{
                  p: 1.25,
                  borderRadius: 2,
                  bgcolor: row.extraCost > 0 ? 'rgba(217,119,6,0.04)' : '#fff',
                }}
              >
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 1 }}>
                  <Box sx={{ minWidth: 0 }}>
                    <Stack direction="row" spacing={0.75} alignItems="center">
                      <Typography variant="caption" fontWeight={800} color="primary">
                        {row.quoteNumber}
                      </Typography>
                      {row.isCustomerSupplied && (
                        <Chip
                          size="small"
                          label={isVi ? 'KH cấp tôn' : 'Cut-only'}
                          sx={{ height: 18, fontSize: '0.62rem', fontWeight: 700, bgcolor: 'rgba(25,118,210,0.1)', color: '#1976d2' }}
                        />
                      )}
                    </Stack>
                    <Typography variant="body2" fontWeight={700} noWrap>
                      {row.clientName}
                    </Typography>
                  </Box>
                  {!guestRestricted && (
                    <Button
                      size="small"
                      variant="outlined"
                      onClick={() => onOpenExtraCost(row)}
                      sx={{ minWidth: 0, px: 1, py: 0.25, fontSize: '0.7rem', textTransform: 'none', flexShrink: 0 }}
                    >
                      {row.extraCost > 0 ? (isVi ? '✎ Sửa chi' : '✎ Edit') : isVi ? '+ Phát sinh' : '+ Extra'}
                    </Button>
                  )}
                </Box>

                <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 0.75, mt: 1, pt: 1, borderTop: '1px dashed #e2e8f0', fontVariantNumeric: 'tabular-nums' }}>
                  <Typography variant="caption" color="text.secondary">
                    {isVi ? 'Doanh thu:' : 'Rev:'}{' '}
                    <strong style={{ color: '#0f172a' }}>{guestRestricted ? '•••' : formatShortVnd(row.total, isVi)}</strong>
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {isVi ? 'Vốn tôn:' : 'Steel:'}{' '}
                    <strong>{guestRestricted ? '•••' : row.isCustomerSupplied ? '0đ' : formatShortVnd(row.steelCost, isVi)}</strong>
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {isVi ? 'Phát sinh:' : 'Extra:'}{' '}
                    <strong style={{ color: row.extraCost > 0 ? '#d97706' : '#64748b' }}>
                      {guestRestricted ? '•••' : row.extraCost > 0 ? `-${formatShortVnd(row.extraCost, isVi)}` : '0đ'}
                    </strong>
                  </Typography>
                  <Typography variant="caption" fontWeight={700} color={row.extraCost > 0 ? 'warning.main' : 'success.main'}>
                    {isVi ? 'Lãi thực:' : 'Actual:'}{' '}
                    {guestRestricted ? '•••' : `+${formatShortVnd(row.actualGross, isVi)} (${row.actualMarginPct.toFixed(0)}%)`}
                  </Typography>
                </Box>
              </Paper>
            ))}
          </Stack>
        ) : (
          <TableContainer>
            <Table
              size="small"
              sx={{
                '& th, & td': { px: 1.15 },
                '& th:first-of-type, & td:first-of-type': { pl: 1.75 },
                '& th:last-of-type, & td:last-of-type': { pr: 1.5 },
              }}
            >
              <TableHead>
                <TableRow sx={{ '& th': { whiteSpace: 'nowrap', fontWeight: 700, color: '#64748b', bgcolor: '#f8fafc', fontSize: '0.74rem' } }}>
                  <TableCell>{isVi ? 'Đơn hàng & Khách' : 'Order & Client'}</TableCell>
                  <TableCell align="right">{isVi ? 'Doanh thu' : 'Revenue'}</TableCell>
                  <TableCell align="right">{isVi ? 'Vốn tôn' : 'Steel Cost'}</TableCell>
                  <TableCell align="right">{isVi ? 'Lãi Dự toán' : 'Est. Gross'}</TableCell>
                  <TableCell align="right">{isVi ? 'Phát sinh / Làm lại' : 'Extra / Rework'}</TableCell>
                  <TableCell align="right">{isVi ? 'Lãi gộp Thực tế' : 'Actual Gross'}</TableCell>
                  <TableCell align="right">{isVi ? 'Ghi nhanh' : 'Action'}</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {jobWatchlist.map((row) => {
                  const hasLeak = row.extraCost > 0;
                  return (
                    <TableRow
                      key={row.quoteId}
                      sx={{ bgcolor: hasLeak ? 'rgba(217,119,6,0.04)' : undefined }}
                      data-testid={`watchlist-row-${row.quoteId}`}
                    >
                      <TableCell>
                        <Stack direction="row" spacing={0.75} alignItems="center">
                          <Typography variant="caption" fontWeight={800} color="primary" sx={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                            {row.quoteNumber}
                          </Typography>
                          {row.isCustomerSupplied && (
                            <Chip
                              size="small"
                              label={isVi ? 'KH cấp tôn' : 'Cut-only'}
                              sx={{ height: 18, fontSize: '0.62rem', fontWeight: 700, bgcolor: 'rgba(25,118,210,0.1)', color: '#1976d2' }}
                            />
                          )}
                        </Stack>
                        <Typography
                          variant="caption"
                          fontWeight={600}
                          title={row.clientName}
                          sx={{ display: 'block', maxWidth: 165 }}
                          noWrap
                        >
                          {row.clientName}
                        </Typography>
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                        {guestRestricted ? <GuestLockedPriceBadge compact reason="view_price" /> : fmtNumOnly(row.total)}
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap', color: 'text.secondary', fontVariantNumeric: 'tabular-nums' }}>
                        {guestRestricted
                          ? '•••'
                          : row.isCustomerSupplied
                            ? isVi
                              ? '0 (Thuần GC)'
                              : '0 (Cut-only)'
                            : fmtNumOnly(row.steelCost)}
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                        {guestRestricted ? (
                          '•••'
                        ) : (
                          <>
                            +{fmtNumOnly(row.estimatedGross)}{' '}
                            <Box component="span" sx={{ fontSize: '0.68rem', color: 'text.secondary' }}>
                              ({row.estimatedMarginPct.toFixed(0)}%)
                            </Box>
                          </>
                        )}
                      </TableCell>
                      <TableCell align="right" sx={{ fontVariantNumeric: 'tabular-nums' }}>
                        {guestRestricted ? (
                          '•••'
                        ) : hasLeak ? (
                          <Box>
                            <Typography variant="caption" fontWeight={800} color="warning.main" sx={{ whiteSpace: 'nowrap' }}>
                              -{fmtNumOnly(row.extraCost)}
                            </Typography>
                            {row.extraCostNote && (
                              <Typography
                                variant="caption"
                                color="text.secondary"
                                noWrap
                                title={row.extraCostNote}
                                sx={{ display: 'block', maxWidth: 145, ml: 'auto', fontSize: '0.66rem' }}
                              >
                                {row.extraCostNote}
                              </Typography>
                            )}
                          </Box>
                        ) : (
                          <Typography variant="caption" color="text.secondary">0</Typography>
                        )}
                      </TableCell>
                      <TableCell
                        align="right"
                        sx={{
                          whiteSpace: 'nowrap',
                          fontWeight: 800,
                          fontVariantNumeric: 'tabular-nums',
                          color: hasLeak ? '#b45309' : '#16a34a',
                        }}
                      >
                        {guestRestricted ? (
                          '•••'
                        ) : (
                          <>
                            +{fmtNumOnly(row.actualGross)}{' '}
                            <Box component="span" sx={{ fontSize: '0.68rem', fontWeight: 700 }}>
                              ({row.actualMarginPct.toFixed(1)}%)
                            </Box>
                          </>
                        )}
                      </TableCell>
                      <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                        <Button
                          size="small"
                          variant="outlined"
                          onClick={() => onOpenExtraCost(row)}
                          data-testid={`watchlist-extra-btn-${row.quoteId}`}
                          sx={{ py: 0.25, px: 1, fontSize: '0.7rem', textTransform: 'none', fontWeight: 700 }}
                        >
                          {hasLeak ? (isVi ? '✎ Sửa chi' : '✎ Edit') : isVi ? '+ Phát sinh' : '+ Extra'}
                        </Button>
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
