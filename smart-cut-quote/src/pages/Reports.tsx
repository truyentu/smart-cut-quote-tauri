/**
 * Reports Page — Workshop Mini-ERP Control Center (3 Streamlined Tabs)
 * 1. Tài chính & Hòa vốn (P&L)
 * 2. Thu tiền & Công nợ (Group-By Client + 1-click Copy Zalo + Pin Debt Task)
 * 3. Sản lượng Máy, Tôn & Đề xê (Auto 100% + Laser Lens Cycle + 1-click Restock Task)
 */

import { useState, useEffect, useCallback } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Paper,
  Snackbar,
  Stack,
  Tab,
  Tabs,
  Typography,
} from '@mui/material';
import FileDownloadIcon from '@mui/icons-material/FileDownload';
import RefreshIcon from '@mui/icons-material/Refresh';
import TuneIcon from '@mui/icons-material/Tune';
import type {
  CustomerDebtSummary,
  DateRange,
  JobMarginRow,
  MiniErpReport,
  OrderPaymentRow,
  PaymentMethod,
  SheetConsumptionRow,
  WorkshopMonthlyExpenseInput,
} from '@smart-cut/core/types/reporting';
import {
  buildZaloDebtMessage,
  formatLocalYmdDate,
  formatShortVnd,
} from '@smart-cut/core/services/miniErpHelpers';
import {
  createTask,
  getCompanyInfo,
  getMiniErpReport,
  getPreviousMonthlyExpense,
  recordQuotePayment,
  updateQuoteExtraCost,
  upsertMonthlyExpense,
} from '../services/database';
import { exportMiniErpReportToExcel } from '../services/excelExportService';
import DateRangeFilter, { buildDateRange } from '../components/Reports/DateRangeFilter';
import FinancePnlTab from '../components/MiniErp/FinancePnlTab';
import ReceivablesTab from '../components/MiniErp/ReceivablesTab';
import ProductionTelemetryTab from '../components/MiniErp/ProductionTelemetryTab';
import MonthlyOverheadDialog from '../components/MiniErp/MonthlyOverheadDialog';
import QuickPaymentDialog, { type QuickPaymentTarget } from '../components/MiniErp/QuickPaymentDialog';
import ExtraCostDialog, { type ExtraCostTarget } from '../components/MiniErp/ExtraCostDialog';
import { useI18n } from '../i18n';
import { isWebGuestRestricted, openWebAuthModal, useWebGuestMode } from '../services/webGuestMode';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';

type MiniErpTabKey = 'pnl' | 'receivables' | 'production';

export default function Reports() {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const guestRestricted = useWebGuestMode() !== 'none';
  const { isMobile } = useResponsiveLayout();

  const [dateRange, setDateRange] = useState<DateRange>(() => buildDateRange('this_month'));
  const [activeTab, setActiveTab] = useState<MiniErpTabKey>('pnl');
  const [report, setReport] = useState<MiniErpReport | null>(null);
  const [shopName, setShopName] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Shared Quick Modals
  const [overheadOpen, setOverheadOpen] = useState(false);
  const [paymentTarget, setPaymentTarget] = useState<QuickPaymentTarget | null>(null);
  const [extraTarget, setExtraTarget] = useState<ExtraCostTarget | null>(null);
  const [toast, setToast] = useState<{ msg: string; severity: 'success' | 'info' } | null>(null);

  const showToast = useCallback((msg: string, severity: 'success' | 'info' = 'success') => {
    setToast({ msg, severity });
  }, []);

  const loadReport = useCallback(async (range: DateRange) => {
    setLoading(true);
    setError(null);
    try {
      const [data, company] = await Promise.all([
        getMiniErpReport(range),
        getCompanyInfo().catch(() => null),
      ]);
      setReport(data);
      setShopName(company?.company_name || '');
    } catch (err) {
      console.error('Failed to load Mini-ERP report:', err);
      setError(String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReport(dateRange);
  }, [dateRange, loadReport]);

  const handleDateRangeChange = useCallback((range: DateRange) => {
    setDateRange(range);
  }, []);

  const handleOpenOverhead = () => {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'view_price' });
      return;
    }
    setOverheadOpen(true);
  };

  const handleSaveOverhead = async (input: WorkshopMonthlyExpenseInput) => {
    await upsertMonthlyExpense(input);
    await loadReport(dateRange);
    showToast(
      isVi
        ? `⚙ Đã lưu Định phí tháng ${input.monthKey} & tính lại Điểm Hòa Vốn!`
        : `⚙ Saved ${input.monthKey} overhead & recalculated break-even!`,
    );
  };

  const handleOpenPayment = (order: OrderPaymentRow) => {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'view_price' });
      return;
    }
    setPaymentTarget({
      quoteId: order.quoteId,
      quoteNumber: order.quoteNumber,
      clientName: order.clientName,
      total: order.total,
      paidAmount: order.paidAmount,
      paymentMethod: order.paymentMethod,
      paymentNote: order.paymentNote,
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
    await loadReport(dateRange);
    showToast(
      isVi
        ? '💰 Đã lưu thanh toán — Bảng Dòng tiền & Công nợ đã tự động cập nhật!'
        : '💰 Payment saved — Cashflow & receivables updated!',
    );
  };

  const handleOpenExtraCost = (row: JobMarginRow) => {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'view_price' });
      return;
    }
    setExtraTarget({
      quoteId: row.quoteId,
      quoteNumber: row.quoteNumber,
      clientName: row.clientName,
      extraCost: row.extraCost,
      extraCostNote: row.extraCostNote,
    });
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
    await loadReport(dateRange);
    showToast(
      isVi
        ? '🔧 Đã cập nhật chi phí phát sinh — Lãi gộp thực tế & Điểm Hòa Vốn đã tự trừ!'
        : '🔧 Extra cost updated — Real gross profit recalculated!',
    );
  };

  const copyTextSafe = (text: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        void Promise.resolve(navigator.clipboard.writeText(text)).catch(() => {});
      }
    } catch {
      // Non-fatal in non-HTTPS contexts
    }
  };

  const handleCopyPhone = (phone: string) => {
    copyTextSafe(phone);
    showToast(
      isVi
        ? `📋 Đã copy SĐT ${phone} — sẵn sàng dán tìm Zalo khách!`
        : `📋 Copied phone ${phone}!`,
      'info',
    );
  };

  const handleCopyZaloDebt = (debt: CustomerDebtSummary) => {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'view_price' });
      return;
    }
    const msg = buildZaloDebtMessage(debt, shopName);
    copyTextSafe(msg);
    showToast(
      isVi
        ? `💬 Đã copy tin nhắn đối chiếu công nợ (${formatShortVnd(debt.totalDebt, true)}) của "${debt.clientName}" — Dán gửi Zalo ngay!`
        : `💬 Copied Zalo debt reconciliation message for "${debt.clientName}"!`,
      'info',
    );
  };

  const handleCreateDebtTask = async (debt: CustomerDebtSummary) => {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'view_price' });
      return;
    }
    const todayYmd = formatLocalYmdDate(new Date());
    const title = isVi
      ? `Thu công nợ ${formatShortVnd(debt.totalDebt, true)} — ${debt.clientName} (${debt.orderNumbers.join(', ')})`
      : `Collect debt ${formatShortVnd(debt.totalDebt, false)} — ${debt.clientName}`;
    await createTask({
      title,
      description: buildZaloDebtMessage(debt, shopName),
      type: 'custom',
      priority: debt.isOverdue ? 'high' : 'medium',
      taskCategory: 'payment',
      dueAt: todayYmd,
      quoteId: debt.primaryQuoteId,
      clientPhone: debt.phone || undefined,
      quoteTotal: debt.totalDebt,
    });
    showToast(
      isVi
        ? `📌 Đã ghim nhắc việc "${title}" lên Bảng điều khiển!`
        : `📌 Pinned debt reminder to Dashboard!`,
    );
  };

  const handleRemindLaserMaintenance = async (beamHours: number, cycleHours: number) => {
    const todayYmd = formatLocalYmdDate(new Date());
    const title = isVi
      ? `Vệ sinh kính bảo vệ & kiểm tra bép Laser (${beamHours.toFixed(1)}/${cycleHours}h tia)`
      : `Clean fiber laser protective lens & inspect nozzle (${beamHours.toFixed(1)}/${cycleHours}h)`;
    await createTask({
      title,
      type: 'custom',
      priority: beamHours >= cycleHours * 0.8 ? 'high' : 'medium',
      taskCategory: 'machine',
      dueAt: todayYmd,
    });
    showToast(
      isVi
        ? '🔧 Đã đẩy nhắc bảo trì kính & bép Laser lên Bảng điều khiển!'
        : '🔧 Pinned laser maintenance task to Dashboard!',
    );
  };

  const handleRemindRestockMaterial = async (row: SheetConsumptionRow) => {
    const todayYmd = formatLocalYmdDate(new Date());
    const title = isVi
      ? `Nhập thêm phôi ${row.materialGroup} ${row.grade} (${row.sheetSpec}) — Kho còn ${row.stockLeft ?? 0} tấm`
      : `Restock ${row.materialGroup} ${row.grade} (${row.sheetSpec}) — ${row.stockLeft ?? 0} left`;
    await createTask({
      title,
      type: 'custom',
      priority: row.stockStatus === 'critical' ? 'high' : 'medium',
      taskCategory: 'material',
      dueAt: todayYmd,
    });
    showToast(
      isVi
        ? `📦 Đã đẩy nhắc việc nhập "${row.materialGroup} ${row.thickness}mm" lên Bảng điều khiển!`
        : `📦 Pinned material restock task to Dashboard!`,
    );
  };

  const handleExport = useCallback(async () => {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'export_report' });
      return;
    }
    if (!report) return;
    try {
      const saved = await exportMiniErpReportToExcel(report);
      if (saved) {
        showToast(
          isVi
            ? `⬇ Đã xuất Excel Quản trị 3 Sheet (Bao_Cao_Quan_Tri_Xuong_${report.activeMonthKey}.xlsx)!`
            : `⬇ Exported 3-sheet Workshop Management Excel!`,
        );
      }
    } catch (err) {
      console.error('Mini-ERP Excel export failed:', err);
      setError(String(err));
    }
  }, [report, isVi, showToast]);

  const debtCount = report?.customerDebts.length || 0;

  return (
    <Box
      data-testid="mini-erp-reports-page"
      sx={{ p: isMobile ? 0 : 2.5, maxWidth: 1320, mx: 'auto', pb: isMobile ? 2 : 3 }}
    >
      {/* Top Header */}
      <Stack
        direction={{ xs: 'column', md: 'row' }}
        justifyContent="space-between"
        alignItems={{ xs: 'stretch', md: 'center' }}
        spacing={1.5}
        sx={{ mb: 2 }}
      >
        <Box>
          <Typography variant={isMobile ? 'h6' : 'h5'} fontWeight={800} sx={{ letterSpacing: '-0.01em' }}>
            {isVi ? 'Quản trị & Báo cáo Xưởng' : 'Workshop Control Center & Reports'}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {isVi
              ? 'Tự động tổng hợp từ Báo giá, Nesting & Kho Đề xê · Không cần nhập liệu kế toán rườm rà'
              : 'Auto-aggregated from Quotes, Nesting & Remnants · Zero double-entry bookkeeping'}
          </Typography>
        </Box>

        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          <Button
            variant="outlined"
            size="small"
            startIcon={<TuneIcon fontSize="small" />}
            onClick={handleOpenOverhead}
            data-testid="reports-overhead-btn"
            sx={{
              fontWeight: 700,
              textTransform: 'none',
              whiteSpace: 'nowrap',
              flex: isMobile ? 1 : undefined,
            }}
          >
            {isVi ? 'Định phí tháng: ' : 'Overhead: '}
            {guestRestricted
              ? '•••'
              : formatShortVnd(report?.expense.totalOverhead || 0, isVi)}
          </Button>
          <Button
            variant="outlined"
            size="small"
            startIcon={<RefreshIcon fontSize="small" />}
            onClick={() => void loadReport(dateRange)}
            disabled={loading}
            sx={{ textTransform: 'none', whiteSpace: 'nowrap' }}
          >
            {isVi ? 'Làm mới' : 'Refresh'}
          </Button>
          <Button
            variant="contained"
            size="small"
            startIcon={<FileDownloadIcon fontSize="small" />}
            onClick={() => void handleExport()}
            disabled={!report || loading}
            data-testid="reports-export-excel-btn"
            sx={{ fontWeight: 700, textTransform: 'none', whiteSpace: 'nowrap', flex: isMobile ? 1 : undefined }}
          >
            {isVi ? 'Xuất Excel (3 Sheet)' : 'Export Excel'}
          </Button>
        </Stack>
      </Stack>

      {/* Date Range Filter (keeps data-testid="reports-date-chips-mobile" intact!) */}
      <Box sx={{ mb: 2 }}>
        <DateRangeFilter value={dateRange} onChange={handleDateRangeChange} />
      </Box>

      {/* 3 Streamlined Mini-ERP Navigation Tabs */}
      <Paper
        elevation={0}
        sx={{
          mb: 2.5,
          border: '1px solid #dde3ec',
          borderRadius: 2.5,
          px: 1,
          overflow: 'hidden',
        }}
      >
        <Tabs
          value={activeTab}
          onChange={(_, v: MiniErpTabKey) => setActiveTab(v)}
          variant="scrollable"
          scrollButtons="auto"
          data-testid="mini-erp-tabs"
          sx={{
            minHeight: 44,
            '& .MuiTab-root': {
              minHeight: 44,
              textTransform: 'none',
              fontWeight: 700,
              fontSize: '0.84rem',
            },
          }}
        >
          <Tab
            value="pnl"
            data-testid="mini-erp-tab-btn-pnl"
            label={isVi ? '💰 1. Tài chính & Hòa vốn (P&L)' : '💰 1. P&L & Break-Even'}
          />
          <Tab
            value="receivables"
            data-testid="mini-erp-tab-btn-receivables"
            label={
              <Stack direction="row" spacing={0.75} alignItems="center">
                <span>{isVi ? '🧾 2. Thu tiền & Công nợ' : '🧾 2. Receivables'}</span>
                <Chip
                  size="small"
                  label={isVi ? `${debtCount} KH nợ` : `${debtCount}`}
                  sx={{
                    height: 19,
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    bgcolor: debtCount > 0 ? 'rgba(217,119,6,0.14)' : '#f1f5f9',
                    color: debtCount > 0 ? '#b45309' : '#64748b',
                  }}
                />
              </Stack>
            }
          />
          <Tab
            value="production"
            data-testid="mini-erp-tab-btn-production"
            label={
              <Stack direction="row" spacing={0.75} alignItems="center">
                <span>{isVi ? '⚙ 3. Sản lượng Máy, Tôn & Đề xê' : '⚙ 3. Machines, Stock & Remnants'}</span>
                <Chip
                  size="small"
                  label="Auto 100%"
                  sx={{
                    height: 19,
                    fontSize: '0.66rem',
                    fontWeight: 700,
                    bgcolor: 'rgba(22,163,74,0.12)',
                    color: '#15803d',
                  }}
                />
              </Stack>
            }
          />
        </Tabs>
      </Paper>

      {/* Error State */}
      {error && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      {/* Loading State */}
      {loading && (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
          <CircularProgress />
        </Box>
      )}

      {/* Active Tab Content */}
      {!loading && report && (
        <>
          {activeTab === 'pnl' && (
            <FinancePnlTab
              report={report}
              onJumpToReceivables={() => setActiveTab('receivables')}
              onOpenOverheadDialog={handleOpenOverhead}
              onOpenExtraCost={handleOpenExtraCost}
            />
          )}
          {activeTab === 'receivables' && (
            <ReceivablesTab
              report={report}
              onCopyPhone={handleCopyPhone}
              onCopyZaloDebt={handleCopyZaloDebt}
              onCreateDebtTask={handleCreateDebtTask}
              onOpenPayment={handleOpenPayment}
            />
          )}
          {activeTab === 'production' && (
            <ProductionTelemetryTab
              report={report}
              onRemindLaserMaintenance={handleRemindLaserMaintenance}
              onRemindRestockMaterial={handleRemindRestockMaterial}
            />
          )}
        </>
      )}

      {/* Shared Modals */}
      <MonthlyOverheadDialog
        open={overheadOpen}
        monthKey={report?.activeMonthKey || ''}
        initialExpense={report?.expense || null}
        onClose={() => setOverheadOpen(false)}
        onLoadPreviousMonth={(mk) => getPreviousMonthlyExpense(mk)}
        onSave={handleSaveOverhead}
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
        open={Boolean(toast)}
        autoHideDuration={4000}
        onClose={() => setToast(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          severity={toast?.severity || 'success'}
          variant="filled"
          onClose={() => setToast(null)}
        >
          {toast?.msg}
        </Alert>
      </Snackbar>
    </Box>
  );
}
