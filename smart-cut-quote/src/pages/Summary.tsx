/**
 * Summary Page - Final step in workflow
 * Left: Quote Details (client info, commercial adjustments, cost breakdown, exports)
 * Right: Parts table with thumbnails
 */

import { useState, useEffect, useMemo } from 'react';
import {
  Box,
  Typography,
  Button,
  Alert,
  CircularProgress,
  Card,
  CardContent,
  Divider,
  Grid,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Paper,
  TextField,
  Snackbar,
  Switch,
  FormControlLabel,
  Chip,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Collapse,
  Stack,
} from '@mui/material';
import { useNavigate } from 'react-router-dom';
import SaveIcon from '@mui/icons-material/Save';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import MonetizationOnIcon from '@mui/icons-material/MonetizationOn';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import TableViewIcon from '@mui/icons-material/TableView';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import AssignmentOutlinedIcon from '@mui/icons-material/AssignmentOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import LockOpenIcon from '@mui/icons-material/LockOpen';
import ShareIcon from '@mui/icons-material/Share';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import { useQuoteStore } from '../stores/quoteStore';
import { generateAndSavePdf, shareOrDownloadQuotePdf } from '../services/pdfService';
import { getMobileSafeSnackbarProps, useResponsiveLayout } from '../hooks/useResponsiveLayout';
import { MobileStickyActionBar } from '../components/Layout/MobileShellContext';
import { ClientQuickPickerBar } from '../components/Client/ClientQuickPickerSheet';
import { exportQuoteDetailToExcel } from '../services/excelExportService';
import { generateAndSaveJobSheetPdf } from '../services/jobSheetPdfService';
import { getAllClients, getAppSettings, getCompanyInfo, updateAppSettings } from '../services/database';
import type { AppSettings, CompanyInfo } from '../services/database/types';
import { Client, QuoteSummary } from '../types/quote';
import DxfThumbnail from '../components/Viewer/DxfThumbnail';
import SmartHintTooltip from '../components/Common/SmartHintTooltip';
import PartThumbnail from '../components/Viewer/PartThumbnail';
import { formatCurrency } from '../lib/formatCurrency';
import EditCostPanel from '../components/EditCost/EditCostPanel';
import QuoteRevisionHistory from '../components/Summary/QuoteRevisionHistory';
import GuestLockedPriceBadge from '../components/SaaS/GuestLockedPriceBadge';
import { useI18n } from '../i18n';
import {
  allocateMaterialCostsByBatch,
  computeQuoteSummary,
  formatZaloQuoteText,
  roundTotalToStep,
  type DiscountMode,
} from '../utils/summaryCalculations';
import {
  generateVietQrDataUrl,
  isVietQrConfigured,
  resolveBankShortName,
} from '../services/vietQrService';
import { TrialDailyLimitError } from '../services/webTrialUsageService';
import {
  isWebGuestRestricted,
  openWebAuthModal,
  useWebGuestMode,
} from '../services/webGuestMode';

const VAT_PRESETS = [
  { label: '0% (Không HĐ)', value: 0 },
  { label: '8%', value: 8 },
  { label: '10%', value: 10 },
];

const DEPOSIT_PRESETS = [0, 30, 50, 100];

export default function Summary() {
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const guestMode = useWebGuestMode();
  const guestRestricted = guestMode !== 'none';
  const { isMobile, isTablet } = useResponsiveLayout();
  const navigate = useNavigate();
  const [mobilePartsExpanded, setMobilePartsExpanded] = useState(false);
  const files = useQuoteStore((state) => state.files);
  const materialCostsByType = useQuoteStore((state) => state.materialCostsByType);
  const nestingResult = useQuoteStore((state) => state.nestingResult);
  const batchedNestingResults = useQuoteStore((state) => state.batchedNestingResults);
  const client = useQuoteStore((state) => state.client);
  const setClient = useQuoteStore((state) => state.setClient);
  const currentQuoteId = useQuoteStore((state) => state.currentQuoteId);
  const currentQuoteNumber = useQuoteStore((state) => state.currentQuoteNumber);
  const saveCurrentQuote = useQuoteStore((state) => state.saveCurrentQuote);
  const updateCurrentQuote = useQuoteStore((state) => state.updateCurrentQuote);
  const updateFile = useQuoteStore((state) => state.updateFile);
  const setSummary = useQuoteStore((state) => state.setSummary);

  const [loading, setLoading] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [exportingJobSheet, setExportingJobSheet] = useState(false);
  const [success, setSuccess] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Settings & company info from database
  const [appSettings, setAppSettings] = useState<AppSettings | null>(null);
  const [companyInfo, setCompanyInfo] = useState<CompanyInfo | null>(null);
  const [taxRate, setTaxRate] = useState(10);
  const [shipping, setShipping] = useState(0);
  const [notes, setNotes] = useState('');
  const [settingsLoaded, setSettingsLoaded] = useState(false);
  const [summary, setSummaryState] = useState<QuoteSummary | null>(null);
  const [summaryMaterialMarkup, setSummaryMaterialMarkup] = useState(0);
  const [defaultMaterialMarkup, setDefaultMaterialMarkup] = useState(0);
  const [showEditCost, setShowEditCost] = useState(false);
  const [showFabInQuote, setShowFabInQuote] = useState(true);

  // Package 1: Commercial closing controls
  const [customerSuppliedMaterial, setCustomerSuppliedMaterial] = useState(false);
  const [discountMode, setDiscountMode] = useState<DiscountMode>('none');
  const [discountValue, setDiscountValue] = useState<number>(0);
  const [depositPercent, setDepositPercent] = useState<number>(50);
  const [includeVietQr, setIncludeVietQr] = useState<boolean>(true);
  const [vietQrDataUrl, setVietQrDataUrl] = useState<string | null>(null);

  // Load settings & company info on mount
  useEffect(() => {
    const loadSettings = async () => {
      try {
        const [settings, company] = await Promise.all([getAppSettings(), getCompanyInfo()]);
        setAppSettings(settings);
        setCompanyInfo(company);
        setTaxRate(settings.default_tax_rate);
        setDefaultMaterialMarkup(settings.default_material_markup);
        setShowFabInQuote(settings.show_fabrication_in_quote);
        setDepositPercent(settings.default_deposit_percent ?? 50);
        setIncludeVietQr(settings.show_vietqr_in_pdf ?? true);
        setSettingsLoaded(true);
      } catch (err) {
        console.error('Failed to load settings:', err);
        setSettingsLoaded(true);
      }
    };
    loadSettings();
  }, []);

  const bankConfigured = isVietQrConfigured(appSettings?.bank_bin, appSettings?.bank_account_no);

  // Compute summary deterministically whenever any commercial input changes
  const computedSummary = useMemo(() => {
    if (files.length === 0 || !settingsLoaded) return null;
    return computeQuoteSummary({
      files,
      materialCostsByType,
      defaultMaterialMarkup,
      summaryMaterialMarkup,
      shipping,
      taxRate,
      customerSuppliedMaterial,
      discountMode,
      discountValue,
      depositPercent,
      minimumOrderAmount: appSettings?.minimum_order_amount || 0,
      quoteRoundingStep: appSettings?.quote_rounding_step || 0,
    });
  }, [
    files,
    materialCostsByType,
    settingsLoaded,
    defaultMaterialMarkup,
    summaryMaterialMarkup,
    shipping,
    taxRate,
    customerSuppliedMaterial,
    discountMode,
    discountValue,
    depositPercent,
    appSettings?.minimum_order_amount,
    appSettings?.quote_rounding_step,
  ]);

  // True outer-area material allocation per material batch (used when showFabInQuote = false)
  const materialAllocationMap = useMemo(() => {
    if (!computedSummary) return new Map<string, number>();
    return allocateMaterialCostsByBatch(
      files,
      computedSummary.materialCostsByType,
      computedSummary.totalMaterialCost
    );
  }, [files, computedSummary]);

  // Sync computed summary to local state & quoteStore
  useEffect(() => {
    if (computedSummary) {
      setSummaryState(computedSummary);
      setSummary(computedSummary);
    }
  }, [computedSummary, setSummary]);

  // Live offline VietQR preview (100% local EMVCo CRC-16 generation — skipped in Web Guest / PendingZalo mode)
  useEffect(() => {
    let cancelled = false;
    if (
      guestRestricted ||
      !includeVietQr ||
      !bankConfigured ||
      !computedSummary ||
      !appSettings?.bank_bin ||
      !appSettings?.bank_account_no
    ) {
      setVietQrDataUrl(null);
      return;
    }
    const qrAmount =
      depositPercent > 0 && computedSummary.depositAmount
        ? computedSummary.depositAmount
        : computedSummary.total;
    const purpose = currentQuoteNumber
      ? `${depositPercent > 0 && depositPercent < 100 ? `Coc ${depositPercent}pct` : 'TT'} ${currentQuoteNumber}`
      : 'Dat coc don hang gia cong laser';

    generateVietQrDataUrl(
      {
        bankBin: appSettings.bank_bin,
        accountNumber: appSettings.bank_account_no,
        amount: qrAmount,
        purpose,
      },
      148
    )
      .then((url) => {
        if (!cancelled) setVietQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setVietQrDataUrl(null);
      });

    return () => {
      cancelled = true;
    };
  }, [
    guestRestricted,
    includeVietQr,
    bankConfigured,
    computedSummary,
    depositPercent,
    currentQuoteNumber,
    appSettings?.bank_bin,
    appSettings?.bank_account_no,
  ]);

  // Quick round total (10k / 50k / 100k)
  const handleQuickRound = (step: number) => {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'view_price' });
      return;
    }
    // Compute natural total without existing discount first so clicking 10k -> 50k -> 100k is predictable
    const natural = computeQuoteSummary({
      files,
      materialCostsByType,
      defaultMaterialMarkup,
      summaryMaterialMarkup,
      shipping,
      taxRate,
      customerSuppliedMaterial,
      discountMode: 'none',
      discountValue: 0,
      depositPercent,
      minimumOrderAmount: appSettings?.minimum_order_amount || 0,
    });
    const rounded = roundTotalToStep(natural.total, step, 'nearest');
    setDiscountMode('target_total');
    setDiscountValue(rounded);
  };

  // Save quote to DB (helper shared by PDF export)
  const ensureQuoteSaved = async (): Promise<{ quoteNumber?: string; resolvedClient?: Client }> => {
    let activeClient = client;
    if (!activeClient) {
      // Mobile users can enter /upload -> /summary directly with default walk-in client ("KHÁCH LẺ").
      // Resolve the seeded cash_sales walk-in record so quotes are never silently dropped on save/export.
      try {
        const dbClients = await getAllClients();
        const walkIn =
          dbClients.find((c) => c.id === 'cash_sales') ||
          dbClients.find((c) => /cash\s*sales|kh[aá]ch\s*l[eẻ]/i.test(c.company_name)) ||
          dbClients[0];
        if (walkIn) {
          activeClient = {
            id: walkIn.id,
            name: walkIn.company_name,
            company: walkIn.company_name,
            email: walkIn.email,
            phone: walkIn.phone,
          };
          setClient(activeClient);
        }
      } catch {
        // Non-fatal fallback
      }
    }
    if (!activeClient) {
      return { quoteNumber: currentQuoteNumber || undefined, resolvedClient: undefined };
    }
    if (currentQuoteId) {
      await updateCurrentQuote({ notes });
      return { quoteNumber: currentQuoteNumber || undefined, resolvedClient: activeClient };
    }
    const savedQuote = await saveCurrentQuote(notes);
    return { quoteNumber: savedQuote.quoteNumber, resolvedClient: activeClient };
  };

  // Save quote and generate PDF
  const handleSave = async () => {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'export_pdf' });
      return;
    }
    if (!summary) {
      setError('Missing required data for export');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      setSuccess(false);

      const { quoteNumber: savedNumber, resolvedClient } = await ensureQuoteSaved();
      if (savedNumber) {
        setToastMessage(`Đã lưu báo giá: ${savedNumber}`);
      }

      const result = await generateAndSavePdf({
        files,
        summary,
        quoteNumber: savedNumber || currentQuoteNumber || undefined,
        client: resolvedClient || client || undefined,
        notes,
        showFabInQuote,
        includeVietQr: includeVietQr && bankConfigured,
        taxRate,
      });

      if (result) {
        setSuccess(true);
      } else {
        setError('Đã hủy xuất file PDF');
      }
    } catch (err: any) {
      if (err instanceof TrialDailyLimitError) {
        // Polite upgrade modal with Zalo 0377.472.967 QR is already displayed by TrialLimitReachedDialog
        setError(err.message);
      } else {
        console.error('Failed to save and export:', err);
        setError(err.message || 'Failed to save and export PDF');
      }
    } finally {
      setLoading(false);
    }
  };

  // Mobile Web Share API PDF (pushes PDF directly to Zalo / Share Sheet, auto-fallback to download)
  const handleSharePdf = async () => {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'export_pdf' });
      return;
    }
    if (!summary) {
      setError('Missing required data for export');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      setSuccess(false);

      const { quoteNumber: savedNumber, resolvedClient } = await ensureQuoteSaved();
      const outcome = await shareOrDownloadQuotePdf({
        files,
        summary,
        quoteNumber: savedNumber || currentQuoteNumber || undefined,
        client: resolvedClient || client || undefined,
        notes,
        showFabInQuote,
        includeVietQr: includeVietQr && bankConfigured,
        taxRate,
      });

      if (outcome.method === 'shared') {
        setSuccess(true);
        setToastMessage(
          savedNumber
            ? isVi
              ? `Đã lưu ${savedNumber} & mở chia sẻ PDF!`
              : `Saved ${savedNumber} & opened PDF share!`
            : isVi
              ? 'Đã mở chia sẻ file PDF!'
              : 'PDF share sheet opened!',
        );
      } else if (outcome.method === 'downloaded') {
        setSuccess(true);
        setToastMessage(
          savedNumber
            ? isVi
              ? `Đã lưu ${savedNumber} & tải xuống PDF!`
              : `Saved ${savedNumber} & downloaded PDF!`
            : isVi
              ? 'Đã tải xuống báo giá PDF!'
              : 'Downloaded PDF quote!',
        );
      } else {
        // User cancelled share sheet — not an error
      }
    } catch (err: any) {
      if (err instanceof TrialDailyLimitError) {
        setError(err.message);
      } else {
        console.error('Failed to share PDF:', err);
        setError(err.message || 'Không thể chia sẻ file PDF');
      }
    } finally {
      setLoading(false);
    }
  };

  // 1-click copy Zalo quote text
  const handleCopyZalo = async () => {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'copy_zalo' });
      return;
    }
    if (!summary) return;
    try {
      const text = formatZaloQuoteText({
        companyName: companyInfo?.company_name,
        companyPhone: companyInfo?.phone,
        quoteNumber: currentQuoteNumber || undefined,
        clientName: client?.name,
        files,
        summary,
        showFabInQuote,
        validityDays: appSettings?.default_validity_days || 7,
        notes,
        bankInfo: bankConfigured
          ? {
              bankName: resolveBankShortName(appSettings?.bank_bin, appSettings?.bank_name),
              accountNo: appSettings?.bank_account_no || '',
              accountName: appSettings?.bank_account_name,
            }
          : undefined,
        formatAmount: formatCurrency,
      });

      await navigator.clipboard.writeText(text);
      setToastMessage(t.summary.zaloCopied);
    } catch (err: any) {
      setError(err?.message || 'Không thể copy nội dung báo giá');
    }
  };

  // Export customer-facing Excel (.xlsx)
  const handleExportExcel = async () => {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'export_excel' });
      return;
    }
    if (!summary) return;
    try {
      setExportingExcel(true);
      setError(null);
      const saved = await exportQuoteDetailToExcel({
        files,
        summary,
        quoteNumber: currentQuoteNumber || undefined,
        client: client || undefined,
        showFabInQuote,
        notes,
      });
      if (saved) {
        setToastMessage(t.summary.excelExported);
      }
    } catch (err: any) {
      console.error('Failed to export Excel:', err);
      setError(err?.message || 'Không thể xuất file Excel');
    } finally {
      setExportingExcel(false);
    }
  };

  // Export shop-floor Job Sheet PDF (ZERO pricing)
  const handleExportJobSheet = async () => {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'export_jobsheet' });
      return;
    }
    try {
      setExportingJobSheet(true);
      setError(null);
      const saved = await generateAndSaveJobSheetPdf({
        files,
        nestingResult,
        batchedNestingResults,
        quoteNumber: currentQuoteNumber || undefined,
        clientName: client?.name,
        notes,
      });
      if (saved) {
        setToastMessage(t.nesting.jobSheetExported);
      }
    } catch (err: any) {
      console.error('Failed to export Job Sheet PDF:', err);
      setError(err?.message || 'Không thể xuất phiếu lệnh cắt xưởng');
    } finally {
      setExportingJobSheet(false);
    }
  };

  const handleOpenEditCost = () => {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'edit_cost' });
      return;
    }
    setShowEditCost(true);
  };

  const handleBack = () => {
    navigate('/nesting');
  };

  const handleFabToggle = async (checked: boolean) => {
    setShowFabInQuote(checked);
    await updateAppSettings({ show_fabrication_in_quote: checked });
  };

  if (!settingsLoaded) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', alignItems: 'center', height: '100%' }}>
        <CircularProgress />
        <Typography sx={{ ml: 2 }}>Loading settings...</Typography>
      </Box>
    );
  }

  if (files.length === 0) {
    return (
      <Box>
        <Typography variant="h4" gutterBottom>
          {t.summary.title}
        </Typography>
        <Alert severity="warning" sx={{ mt: 2 }}>
          No parts in the quote. Please add parts from the Upload page.
        </Alert>
        <Box sx={{ mt: 2 }}>
          <Button variant="outlined" startIcon={<ArrowBackIcon />} onClick={() => navigate('/upload')}>
            {t.common.back}
          </Button>
        </Box>
      </Box>
    );
  }

  if (!summary) {
    return (
      <Box>
        <Typography variant="h4" gutterBottom>
          {t.summary.title}
        </Typography>
        <Alert severity="error" sx={{ mt: 2 }}>
          Unable to calculate costs. Please ensure all parts have materials and machines assigned.
        </Alert>
        <Box sx={{ mt: 2 }}>
          <Button variant="outlined" startIcon={<ArrowBackIcon />} onClick={() => navigate('/library')}>
            {t.common.back}
          </Button>
        </Box>
      </Box>
    );
  }

  if (isMobile) {
    return (
      <Box data-testid="summary-mobile-view" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, pb: 1 }}>
        {/* Integrated Client Quick Picker Bar */}
        <ClientQuickPickerBar />

        {currentQuoteNumber && (
          <Alert severity="info" sx={{ py: 0.25 }}>
            {isVi ? 'Mã báo giá:' : 'Quote #:'} <strong>{currentQuoteNumber}</strong>
          </Alert>
        )}

        {/* Cut-only subcontracting switch */}
        <Paper
          variant="outlined"
          sx={{
            p: 1.25,
            borderRadius: 2.5,
            borderColor: customerSuppliedMaterial ? 'warning.main' : '#E2E8F0',
            bgcolor: customerSuppliedMaterial ? 'rgba(255, 152, 0, 0.08)' : '#FFFFFF',
          }}
        >
          <FormControlLabel
            sx={{ m: 0, width: '100%', justifyContent: 'space-between' }}
            labelPlacement="start"
            control={
              <Switch
                checked={customerSuppliedMaterial}
                onChange={(e) => setCustomerSuppliedMaterial(e.target.checked)}
                color="warning"
                data-testid="summary-mobile-cutonly-switch"
              />
            }
            label={
              <Box>
                <Typography variant="body2" sx={{ fontWeight: 700, color: '#0F172A' }}>
                  {t.summary.customerSuppliedMaterial}
                </Typography>
                {customerSuppliedMaterial && (
                  <Typography variant="caption" color="warning.dark" sx={{ display: 'block' }}>
                    {t.summary.customerSuppliedHint}
                  </Typography>
                )}
              </Box>
            }
          />
        </Paper>

        {/* VAT & Commercial Controls */}
        <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2.5, borderColor: '#E2E8F0' }}>
          <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 0.75 }}>
            {t.summary.vatPresetLabel}
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap', mb: 1.25 }}>
            {VAT_PRESETS.map((preset) => (
              <Chip
                key={preset.value}
                label={preset.value === 0 ? (isVi ? '0% (Không HĐ)' : '0% (No VAT)') : preset.label}
                color={taxRate === preset.value ? 'primary' : 'default'}
                variant={taxRate === preset.value ? 'filled' : 'outlined'}
                onClick={() => setTaxRate(preset.value)}
                sx={{ minHeight: 36, fontWeight: 700 }}
              />
            ))}
            <TextField
              size="small"
              type="number"
              value={taxRate}
              onChange={(e) => setTaxRate(Math.max(0, Number(e.target.value) || 0))}
              slotProps={{ htmlInput: { min: 0, max: 30, step: 1, inputMode: 'numeric' } }}
              sx={{ width: 72 }}
              label="%"
            />
          </Box>

          {/* Quick Rounding & Discount (HIDDEN in Guest Mode — anti-DOM-leak) */}
          {!guestRestricted && (
            <Box sx={{ p: 1.25, mb: 1.25, bgcolor: '#F8FAFC', borderRadius: 2, border: '1px solid #E2E8F0' }}>
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, display: 'block', mb: 0.75 }}>
                {t.summary.discountAndRounding}
              </Typography>
              <ToggleButtonGroup
                exclusive
                size="small"
                fullWidth
                value={discountMode}
                onChange={(_, val: DiscountMode | null) => {
                  if (!val) return;
                  setDiscountMode(val);
                  if (val === 'none') {
                    setDiscountValue(0);
                  } else if (val === 'target_total' && summary) {
                    setDiscountValue(Math.round(summary.total));
                  } else {
                    setDiscountValue(0);
                  }
                }}
                sx={{ mb: 1 }}
              >
                <ToggleButton value="none" sx={{ py: 0.5, fontSize: '0.72rem' }}>
                  {isVi ? 'Không' : 'None'}
                </ToggleButton>
                <ToggleButton value="percent" sx={{ py: 0.5, fontSize: '0.72rem' }}>
                  {isVi ? 'Giảm %' : '% Off'}
                </ToggleButton>
                <ToggleButton value="fixed" sx={{ py: 0.5, fontSize: '0.72rem' }}>
                  {isVi ? 'Giảm tiền' : 'Fixed'}
                </ToggleButton>
                <ToggleButton value="target_total" sx={{ py: 0.5, fontSize: '0.72rem' }}>
                  {isVi ? 'Chốt giá' : 'Target'}
                </ToggleButton>
              </ToggleButtonGroup>

              {discountMode !== 'none' && (
                <TextField
                  fullWidth
                  size="small"
                  type="number"
                  label={
                    discountMode === 'percent'
                      ? isVi
                        ? 'Chiết khấu (%)'
                        : 'Discount (%)'
                      : discountMode === 'fixed'
                      ? isVi
                        ? 'Số tiền giảm (VND)'
                        : 'Discount Amount (VND)'
                      : isVi
                        ? 'Tổng tiền chốt (VND)'
                        : 'Target Total (VND)'
                  }
                  value={discountValue}
                  onChange={(e) => setDiscountValue(Math.max(0, Number(e.target.value) || 0))}
                  slotProps={{
                    htmlInput: {
                      min: 0,
                      max: discountMode === 'percent' ? 100 : undefined,
                      step: discountMode === 'percent' ? 1 : 10000,
                      inputMode: 'numeric',
                    },
                  }}
                  sx={{ mb: 1 }}
                />
              )}

              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                <Typography variant="caption" color="text.secondary">
                  {isVi ? 'Làm tròn nhanh:' : 'Quick round:'}
                </Typography>
                {[
                  { label: '10k', step: 10000 },
                  { label: '50k', step: 50000 },
                  { label: '100k', step: 100000 },
                ].map((opt) => (
                  <Chip
                    key={opt.step}
                    size="small"
                    variant="outlined"
                    label={opt.label}
                    onClick={() => handleQuickRound(opt.step)}
                    sx={{ minHeight: 32, fontWeight: 700 }}
                  />
                ))}
              </Box>
            </Box>
          )}

          <TextField
            fullWidth
            size="small"
            label={t.summary.shipping}
            type="number"
            value={shipping}
            onChange={(e) => setShipping(Math.max(0, Number(e.target.value)))}
            slotProps={{ htmlInput: { min: 0, step: 10000, inputMode: 'numeric' } }}
          />
        </Paper>

        {/* Cost Breakdown Card (STRICT Anti-DOM-Leak when Guest) */}
        {guestRestricted ? (
          <Paper
            variant="outlined"
            data-testid="summary-guest-unlock-card"
            sx={{
              p: 1.75,
              borderRadius: 2.5,
              bgcolor: '#FFF8EB',
              borderColor: '#F59E0B',
              borderWidth: 1.5,
            }}
          >
            <Stack spacing={0.75}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Typography variant="body2" fontWeight={600}>{t.summary.totalFabrication}</Typography>
                <GuestLockedPriceBadge compact testId="summary-masked-fab" />
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Typography variant="body2">{t.summary.totalMaterial}</Typography>
                {customerSuppliedMaterial ? (
                  <Typography variant="caption" color="warning.dark">
                    ({t.summary.customerSuppliedTag})
                  </Typography>
                ) : (
                  <GuestLockedPriceBadge compact testId="summary-masked-mat-total" />
                )}
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Typography variant="body2">{t.summary.subtotal}:</Typography>
                <GuestLockedPriceBadge compact testId="summary-masked-subtotal" />
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Typography variant="body2">{t.summary.tax} ({taxRate}%):</Typography>
                <GuestLockedPriceBadge compact testId="summary-masked-tax" />
              </Box>
              <Divider />
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Typography variant="subtitle1" fontWeight={800}>{t.summary.grandTotal}:</Typography>
                <GuestLockedPriceBadge compact testId="summary-masked-total" />
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Typography variant="body2" color="warning.dark" fontWeight={600}>
                  {isVi ? 'Đặt cọc' : 'Deposit'} ({depositPercent}%):
                </Typography>
                <GuestLockedPriceBadge compact testId="summary-masked-deposit" />
              </Box>
              <Divider />
              <Typography variant="body2" sx={{ fontWeight: 700, color: '#92400E', lineHeight: 1.45 }}>
                {guestMode === 'pending_zalo'
                  ? isVi
                    ? 'Tài khoản đang chờ Admin duyệt Zalo 0377.472.967 để xem giá chi tiết & xuất file.'
                    : 'Awaiting Zalo 0377.472.967 approval to unlock pricing & exports.'
                  : isVi
                    ? 'Đăng ký qua SĐT Zalo để mở khóa Miễn phí trải nghiệm sớm - Đầy đủ tính năng, xem giá chi tiết & chia sẻ PDF.'
                    : 'Sign up via Zalo phone for Free Early Access — Full Features to unlock pricing & PDF sharing.'}
              </Typography>
              <Button
                variant="contained"
                color="warning"
                fullWidth
                startIcon={<LockOpenIcon />}
                onClick={() => openWebAuthModal({ initialTab: 'register', reason: 'view_price' })}
                data-testid="summary-guest-register-btn"
                sx={{ minHeight: 44, fontWeight: 800, borderRadius: 2 }}
              >
                {guestMode === 'pending_zalo'
                  ? isVi
                    ? 'Mở mã kích hoạt Zalo'
                    : 'Open Zalo Code'
                  : isVi
                    ? 'Miễn phí trải nghiệm sớm (Zalo)'
                    : 'Free Early Access (Zalo)'}
              </Button>
            </Stack>
          </Paper>
        ) : (
          <Paper variant="outlined" sx={{ p: 1.5, borderRadius: 2.5, borderColor: '#CBD5E1', bgcolor: '#FFFFFF' }}>
            <Stack spacing={0.75}>
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Typography variant="body2" fontWeight={600}>{t.summary.totalFabrication}</Typography>
                <Typography variant="body2" fontWeight={700}>{formatCurrency(summary.totalFabricationCost)}</Typography>
              </Box>

              {customerSuppliedMaterial ? (
                <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Typography variant="body2">{t.summary.totalMaterial}</Typography>
                  <Typography variant="caption" color="warning.dark" fontWeight={700}>
                    0 ₫ ({t.summary.customerSuppliedTag})
                  </Typography>
                </Box>
              ) : (
                <>
                  {summary.materialCostsByType.map((mat, idx) => (
                    <Box key={idx} sx={{ display: 'flex', justifyContent: 'space-between', pl: 1 }}>
                      <Typography variant="caption" color="text.secondary">
                        {mat.materialGroup} {mat.grade} {mat.thickness}mm ({mat.area.toFixed(2)}m²)
                      </Typography>
                      <Typography variant="caption">{formatCurrency(mat.totalCost)}</Typography>
                    </Box>
                  ))}
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Typography variant="body2">{t.summary.totalMaterial}</Typography>
                    <Typography variant="body2" fontWeight={700}>{formatCurrency(summary.totalMaterialCost)}</Typography>
                  </Box>
                </>
              )}

              {summary.minimumOrderAdjustment && summary.minimumOrderAdjustment > 0 ? (
                <Box sx={{ display: 'flex', justifyContent: 'space-between', color: 'info.dark' }}>
                  <Typography variant="body2">
                    {isVi ? 'Phụ thu đơn tối thiểu:' : 'Minimum order surcharge:'}
                  </Typography>
                  <Typography variant="body2" fontWeight={700}>
                    +{formatCurrency(summary.minimumOrderAdjustment)}
                  </Typography>
                </Box>
              ) : null}

              {summary.discountAmount && summary.discountAmount > 0 ? (
                <Box sx={{ display: 'flex', justifyContent: 'space-between', color: 'success.main' }}>
                  <Typography variant="body2">
                    {isVi ? 'Chiết khấu' : 'Discount'}
                    {summary.discountPercent ? ` (${summary.discountPercent}%)` : ''}:
                  </Typography>
                  <Typography variant="body2" fontWeight={700}>-{formatCurrency(summary.discountAmount)}</Typography>
                </Box>
              ) : null}

              <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                <Typography variant="body2">{t.summary.subtotal}:</Typography>
                <Typography variant="body2">{formatCurrency(summary.subtotal)}</Typography>
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                <Typography variant="body2">{t.summary.tax} ({taxRate}%):</Typography>
                <Typography variant="body2">{formatCurrency(summary.tax)}</Typography>
              </Box>
              {summary.roundingAdjustment && Math.abs(summary.roundingAdjustment) >= 1 ? (
                <Box sx={{ display: 'flex', justifyContent: 'space-between', color: 'text.secondary' }}>
                  <Typography variant="body2">
                    {isVi ? 'Điều chỉnh làm tròn:' : 'Rounding adjustment:'}
                  </Typography>
                  <Typography variant="body2">
                    {summary.roundingAdjustment > 0 ? '+' : ''}
                    {formatCurrency(summary.roundingAdjustment)}
                  </Typography>
                </Box>
              ) : null}
              <Divider />
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Typography variant="subtitle1" fontWeight={800}>{t.summary.grandTotal}:</Typography>
                <Typography variant="h6" color="primary" fontWeight={800}>
                  {formatCurrency(summary.total)}
                </Typography>
              </Box>
              {summary.depositAmount && summary.depositAmount > 0 ? (
                <Box sx={{ display: 'flex', justifyContent: 'space-between', color: 'warning.dark' }}>
                  <Typography variant="body2" fontWeight={600}>
                    {isVi ? 'Đặt cọc' : 'Deposit'} ({depositPercent}%):
                  </Typography>
                  <Typography variant="body2" fontWeight={800}>{formatCurrency(summary.depositAmount)}</Typography>
                </Box>
              ) : null}
            </Stack>

            {/* Mobile Deposit % & VietQR Controls (hidden when Guest) */}
            <Box
              data-testid="summary-mobile-deposit-vietqr"
              sx={{ mt: 1.5, p: 1.25, borderRadius: 2, border: '1px solid #E2E8F0', bgcolor: '#F8FAFC' }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.75 }}>
                <Typography variant="caption" fontWeight={700} sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                  <QrCode2Icon fontSize="inherit" color="primary" />
                  {isVi ? 'VietQR & Đặt cọc trên PDF' : 'VietQR & Deposit on PDF'}
                </Typography>
                <Switch
                  size="small"
                  checked={includeVietQr && bankConfigured}
                  disabled={!bankConfigured}
                  onChange={(e) => setIncludeVietQr(e.target.checked)}
                  inputProps={{ 'aria-label': isVi ? 'Bật VietQR trên PDF' : 'Include VietQR in PDF' }}
                />
              </Box>
              <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                {DEPOSIT_PRESETS.map((pct) => (
                  <Chip
                    key={pct}
                    size="small"
                    label={
                      pct === 0
                        ? isVi
                          ? 'Không cọc'
                          : 'No deposit'
                        : pct === 100
                          ? '100%'
                          : isVi
                            ? `Cọc ${pct}%`
                            : `${pct}%`
                    }
                    color={depositPercent === pct ? 'primary' : 'default'}
                    variant={depositPercent === pct ? 'filled' : 'outlined'}
                    onClick={() => setDepositPercent(pct)}
                    sx={{ minHeight: 32, fontWeight: 700 }}
                  />
                ))}
              </Box>
            </Box>

            {/* Compact VietQR Card (hidden when Guest) */}
            {includeVietQr && bankConfigured && vietQrDataUrl && (
              <Box
                sx={{
                  mt: 1.5,
                  p: 1.25,
                  borderRadius: 2,
                  border: '1px solid #93C5FD',
                  bgcolor: '#EFF6FF',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1.25,
                }}
              >
                <Box
                  component="img"
                  src={vietQrDataUrl}
                  alt="VietQR NAPAS 247"
                  sx={{ width: 72, height: 72, borderRadius: 1, bgcolor: '#FFFFFF', p: 0.5, flexShrink: 0 }}
                />
                <Box sx={{ minWidth: 0 }}>
                  <Chip size="small" color="primary" label="VietQR NAPAS 247" sx={{ height: 20, fontSize: '0.68rem', mb: 0.35 }} />
                  <Typography variant="body2" fontWeight={700} noWrap>
                    {resolveBankShortName(appSettings?.bank_bin, appSettings?.bank_name)} · {appSettings?.bank_account_no}
                  </Typography>
                  {appSettings?.bank_account_name && (
                    <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                      {appSettings.bank_account_name}
                    </Typography>
                  )}
                </Box>
              </Box>
            )}
          </Paper>
        )}

        {/* Collapsible Parts List */}
        <Paper variant="outlined" sx={{ borderRadius: 2.5, borderColor: '#E2E8F0', overflow: 'hidden' }}>
          <Button
            fullWidth
            color="inherit"
            onClick={() => setMobilePartsExpanded((v) => !v)}
            endIcon={mobilePartsExpanded ? <ExpandLessIcon /> : <ExpandMoreIcon />}
            data-testid="summary-mobile-parts-toggle"
            sx={{
              minHeight: 44,
              justifyContent: 'space-between',
              px: 1.5,
              textTransform: 'none',
              fontWeight: 700,
              color: '#0F172A',
            }}
          >
            {t.summary.parts} ({files.length} {isVi ? 'loại' : 'types'} · {files.reduce((s, f) => s + f.quantity, 0)} {isVi ? 'cái' : 'pcs'})
          </Button>
          <Collapse in={mobilePartsExpanded}>
            <Divider />
            <Stack spacing={1} sx={{ p: 1.25 }}>
              {files.map((file) => {
                const combinedLine =
                  (file.totalFabricationCost || 0) + (materialAllocationMap.get(file.id) || 0);
                return (
                  <Box
                    key={file.id}
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 1,
                      pb: 1,
                      borderBottom: '1px dashed #E2E8F0',
                      '&:last-child': { borderBottom: 'none', pb: 0 },
                    }}
                  >
                    <Box
                      sx={{
                        width: 40,
                        height: 40,
                        borderRadius: 1,
                        border: '1px solid #E2E8F0',
                        overflow: 'hidden',
                        flexShrink: 0,
                      }}
                    >
                      {file.partPolygon ? (
                        <PartThumbnail
                          exterior={file.partPolygon.exterior}
                          holes={file.partPolygon.holes}
                          internalLines={file.partPolygon.internalLines}
                          boundingBox={file.partPolygon.boundingBox}
                          size={40}
                        />
                      ) : (
                        <DxfThumbnail filePath={file.path} size={40} version={file.editVersion} />
                      )}
                    </Box>
                    <Box sx={{ minWidth: 0, flex: 1 }}>
                      <Typography variant="body2" fontWeight={700} noWrap>
                        {file.name}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" noWrap sx={{ display: 'block' }}>
                        SL: {file.quantity} • {file.materialGroup || file.material?.name || 'N/A'}{' '}
                        {file.materialThickness || file.material?.thickness
                          ? `${file.materialThickness || file.material?.thickness}mm`
                          : ''}
                        {(file.sheetMetalMeta?.manualBendStrokesOverride ??
                          file.sheetMetalMeta?.effectiveBendStrokes ??
                          0) > 0
                          ? ` • ${isVi ? 'Chấn' : 'Bends'}: ${
                              file.sheetMetalMeta?.manualBendStrokesOverride ??
                              file.sheetMetalMeta?.effectiveBendStrokes
                            }`
                          : ''}
                      </Typography>
                    </Box>
                    <Box sx={{ textAlign: 'right', flexShrink: 0 }}>
                      {guestRestricted ? (
                        <GuestLockedPriceBadge compact testId="summary-masked-part-total" />
                      ) : (
                        <Typography variant="body2" fontWeight={700} color="primary">
                          {formatCurrency(showFabInQuote ? file.totalFabricationCost || 0 : combinedLine)}
                        </Typography>
                      )}
                    </Box>
                  </Box>
                );
              })}
            </Stack>
          </Collapse>
        </Paper>

        {/* Notes */}
        <TextField
          fullWidth
          multiline
          rows={2}
          size="small"
          label={isVi ? 'Ghi chú báo giá' : 'Quote Notes'}
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={isVi ? 'Tiến độ giao hàng, điều kiện thanh toán...' : 'Delivery schedule, payment terms...'}
        />

        {/* Secondary Export Buttons (Excel & Job Sheet — EditCostPanel hidden on < 768px) */}
        <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 1 }}>
          <Button
            variant="outlined"
            color={guestRestricted ? 'warning' : 'info'}
            size="small"
            startIcon={
              guestRestricted ? (
                <LockOutlinedIcon fontSize="small" />
              ) : exportingExcel ? (
                <CircularProgress size={14} />
              ) : (
                <TableViewIcon fontSize="small" />
              )
            }
            onClick={handleExportExcel}
            disabled={exportingExcel}
            data-testid="summary-export-excel-btn"
            sx={{ minHeight: 40, borderRadius: 2, fontWeight: 700, fontSize: '0.78rem' }}
          >
            {t.summary.exportExcel}
          </Button>
          <Button
            variant="outlined"
            color={guestRestricted ? 'warning' : 'secondary'}
            size="small"
            startIcon={
              guestRestricted ? (
                <LockOutlinedIcon fontSize="small" />
              ) : exportingJobSheet ? (
                <CircularProgress size={14} />
              ) : (
                <AssignmentOutlinedIcon fontSize="small" />
              )
            }
            onClick={handleExportJobSheet}
            disabled={exportingJobSheet}
            data-testid="summary-export-jobsheet-btn"
            sx={{ minHeight: 40, borderRadius: 2, fontWeight: 700, fontSize: '0.78rem' }}
          >
            {t.nesting.exportJobSheet}
          </Button>
        </Box>

        {success && (
          <Alert severity="success" icon={<CheckCircleIcon />}>
            {isVi ? 'Đã lưu và xuất báo giá PDF!' : 'Saved and shared PDF quote!'}
          </Alert>
        )}
        {error && <Alert severity="error">{error}</Alert>}

        {/* Sticky Bottom Action Bar: Copy Zalo + Web Share PDF */}
        <MobileStickyActionBar>
          <Stack spacing={0.75}>
            {!guestRestricted && (
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
                  {t.summary.grandTotal}:
                </Typography>
                <Typography variant="subtitle1" color="primary" sx={{ fontWeight: 800 }}>
                  {formatCurrency(summary.total)}
                </Typography>
              </Box>
            )}
            <Box sx={{ display: 'flex', gap: 0.75, alignItems: 'center' }}>
              <Button
                variant="outlined"
                color="inherit"
                onClick={handleBack}
                sx={{ minHeight: 44, minWidth: 44, px: 1.25, borderRadius: 2, flexShrink: 0 }}
                aria-label={t.common.back}
              >
                <ArrowBackIcon fontSize="small" />
              </Button>
              <Button
                variant="outlined"
                color={guestRestricted ? 'warning' : 'success'}
                startIcon={guestRestricted ? <LockOutlinedIcon fontSize="small" /> : <ContentCopyIcon fontSize="small" />}
                onClick={handleCopyZalo}
                data-testid="summary-copy-zalo-btn"
                sx={{
                  flex: 1,
                  minHeight: 44,
                  fontWeight: 800,
                  borderRadius: 2,
                  fontSize: '0.84rem',
                  whiteSpace: 'nowrap',
                }}
              >
                {isVi ? 'Copy Zalo' : 'Copy Zalo'}
              </Button>
              <Button
                variant={guestRestricted ? 'outlined' : 'contained'}
                color={guestRestricted ? 'warning' : 'primary'}
                startIcon={
                  guestRestricted ? (
                    <LockOutlinedIcon fontSize="small" />
                  ) : loading ? (
                    <CircularProgress size={16} color="inherit" />
                  ) : (
                    <ShareIcon fontSize="small" />
                  )
                }
                onClick={() => void handleSharePdf()}
                disabled={loading}
                data-testid="summary-save-pdf-btn"
                data-share-mode="web-share"
                sx={{
                  flex: 1.2,
                  minHeight: 44,
                  fontWeight: 800,
                  borderRadius: 2,
                  fontSize: '0.86rem',
                  whiteSpace: 'nowrap',
                }}
              >
                {loading
                  ? isVi
                    ? 'Đang tạo...'
                    : 'Saving...'
                  : isVi
                    ? 'Chia sẻ PDF'
                    : 'Share PDF'}
              </Button>
            </Box>
          </Stack>
        </MobileStickyActionBar>

        <Snackbar
          open={Boolean(toastMessage)}
          autoHideDuration={3000}
          onClose={() => setToastMessage(null)}
          message={toastMessage || ''}
          data-testid="summary-mobile-snackbar"
          {...getMobileSafeSnackbarProps(true)}
        />
      </Box>
    );
  }

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      {isTablet && (
        <Box sx={{ mb: 1.5, flexShrink: 0 }}>
          <ClientQuickPickerBar />
        </Box>
      )}
      <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 2, mb: 1.5, flexWrap: 'wrap' }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
          <Typography variant="h4" sx={{ fontSize: { xs: '1.5rem', xl: '2rem' } }}>
            {t.summary.title}
          </Typography>
          {currentQuoteId && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Alert severity="info" sx={{ py: 0 }}>
                {currentQuoteNumber}
              </Alert>
              <QuoteRevisionHistory quoteId={currentQuoteId} currentRevision={1} />
            </Box>
          )}
        </Box>
        <Button variant="outlined" size="small" startIcon={<ArrowBackIcon />} onClick={handleBack}>
          {t.common.back}
        </Button>
      </Box>

      <Grid container spacing={2} sx={{ flexGrow: 1, minHeight: 0, overflow: { md: 'hidden' } }}>
        {/* Left: Quote Details & Commercial Closing Controls */}
        <Grid size={{ xs: 12, md: 5, lg: 4 }} sx={{ height: { md: '100%' }, minHeight: 0 }}>
          <Card sx={{ height: '100%', overflowY: 'auto' }}>
            <CardContent sx={{ p: { xs: 1.5, xl: 2 } }}>
              <Typography variant="h6" gutterBottom>
                {t.summary.quoteDetails}
              </Typography>

              {/* Quote Info */}
              <Box sx={{ mt: 1 }}>
                {currentQuoteNumber && (
                  <Typography variant="body2" gutterBottom>
                    Quote #: <strong>{currentQuoteNumber}</strong>
                  </Typography>
                )}
                <Typography variant="body2" gutterBottom>
                  Ngày: {new Date().toLocaleDateString('vi-VN')} &bull; Khách: <strong>{client?.name || 'KHÁCH LẺ'}</strong>
                  {client?.phone ? ` (${client.phone})` : ''}
                </Typography>
              </Box>

              {/* Customer-Supplied Material Toggle (Cut-only subcontracting) */}
              <Box
                sx={{
                  mt: 1.5,
                  p: 1,
                  borderRadius: 1,
                  border: '1px solid',
                  borderColor: customerSuppliedMaterial ? 'warning.main' : 'divider',
                  bgcolor: customerSuppliedMaterial ? 'rgba(255, 152, 0, 0.08)' : 'transparent',
                }}
              >
                <FormControlLabel
                  sx={{ m: 0 }}
                  control={
                    <Switch
                      checked={customerSuppliedMaterial}
                      onChange={(e) => setCustomerSuppliedMaterial(e.target.checked)}
                      size="small"
                      color="warning"
                    />
                  }
                  label={
                    <Typography variant="body2" fontWeight={customerSuppliedMaterial ? 'bold' : 'normal'}>
                      {t.summary.customerSuppliedMaterial}
                    </Typography>
                  }
                />
                {customerSuppliedMaterial && (
                  <Typography variant="caption" color="warning.dark" display="block" sx={{ mt: 0.25 }}>
                    {t.summary.customerSuppliedHint}
                  </Typography>
                )}
              </Box>

              <Divider sx={{ my: 1.5 }} />

              {/* Cost Breakdown */}
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                <Typography variant="body2" fontWeight="bold">{t.summary.totalFabrication}</Typography>
                {guestRestricted ? (
                  <GuestLockedPriceBadge compact testId="summary-masked-fab" />
                ) : (
                  <Typography variant="body2" fontWeight="bold">{formatCurrency(summary.totalFabricationCost)}</Typography>
                )}
              </Box>

              <Typography variant="subtitle2" fontWeight="bold" gutterBottom>
                {t.summary.materialCost}
              </Typography>
              {customerSuppliedMaterial ? (
                <Typography variant="body2" color="warning.dark" sx={{ pl: 1, mb: 1 }}>
                  {guestRestricted
                    ? `(${t.summary.customerSuppliedTag})`
                    : `0 ₫ (${t.summary.customerSuppliedTag})`}
                </Typography>
              ) : (
                <>
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.4, mb: 0.75 }}>
                    {summary.materialCostsByType.map((material, idx) => (
                      <Box key={idx} sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', pl: 1, gap: 0.5 }}>
                        <Typography variant="caption" color="text.secondary">
                          {material.materialGroup} {material.grade} ({material.thickness}mm) - {material.area.toFixed(2)}m²
                        </Typography>
                        {guestRestricted ? (
                          <GuestLockedPriceBadge compact testId="summary-masked-mat-item" />
                        ) : (
                          <Typography variant="caption">{formatCurrency(material.totalCost)}</Typography>
                        )}
                      </Box>
                    ))}
                  </Box>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1 }}>
                    <Typography variant="body2">{t.summary.totalMaterial}</Typography>
                    {guestRestricted ? (
                      <GuestLockedPriceBadge compact testId="summary-masked-mat-total" />
                    ) : (
                      <Typography variant="body2" fontWeight="bold">{formatCurrency(summary.totalMaterialCost)}</Typography>
                    )}
                  </Box>

                  {/* Material Markup Adjustment */}
                  {!guestRestricted && (
                    <Box sx={{ mb: 1, p: 1, bgcolor: 'action.hover', borderRadius: 1 }}>
                      <Typography variant="caption" color="text.secondary" gutterBottom display="block">
                        {t.summary.materialMarkup}: {defaultMaterialMarkup}% + {summaryMaterialMarkup}% = {defaultMaterialMarkup + summaryMaterialMarkup}%
                      </Typography>
                      <TextField
                        fullWidth
                        size="small"
                        type="number"
                        label={`${t.summary.materialMarkup} thêm (%)`}
                        value={summaryMaterialMarkup}
                        onChange={(e) => setSummaryMaterialMarkup(Number(e.target.value))}
                        slotProps={{ htmlInput: { min: 0, step: 1 } }}
                      />
                    </Box>
                  )}
                </>
              )}

              <FormControlLabel
                sx={{ mb: 0.5 }}
                control={
                  <Switch
                    checked={showFabInQuote}
                    onChange={(e) => handleFabToggle(e.target.checked)}
                    size="small"
                  />
                }
                label={<Typography variant="body2">{t.summary.showFabricationInQuote}</Typography>}
              />

              <Divider sx={{ my: 1.5 }} />

              {/* VAT Quick Presets + Shipping */}
              <Box sx={{ display: 'grid', gap: 1.25 }}>
                <Box>
                  <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.5 }}>
                    {t.summary.vatPresetLabel}
                  </Typography>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flexWrap: 'wrap' }}>
                    {VAT_PRESETS.map((preset) => (
                      <Chip
                        key={preset.value}
                        size="small"
                        label={preset.label}
                        color={taxRate === preset.value ? 'primary' : 'default'}
                        variant={taxRate === preset.value ? 'filled' : 'outlined'}
                        onClick={() => setTaxRate(preset.value)}
                      />
                    ))}
                    <TextField
                      size="small"
                      type="number"
                      value={taxRate}
                      onChange={(e) => setTaxRate(Math.max(0, Number(e.target.value)))}
                      slotProps={{ htmlInput: { min: 0, max: 30, step: 1 } }}
                      sx={{ width: 68 }}
                      label="%"
                    />
                  </Box>
                </Box>

                {/* Discount & Quick Round Controls (hidden in Web Guest / PendingZalo mode so target_total cannot leak summary.total) */}
                {!guestRestricted && (
                  <Box sx={{ p: 1, bgcolor: 'action.hover', borderRadius: 1 }}>
                    <Typography variant="caption" color="text.secondary" display="block" sx={{ mb: 0.5 }}>
                      {t.summary.discountAndRounding}
                    </Typography>
                    <ToggleButtonGroup
                      exclusive
                      size="small"
                      fullWidth
                      value={discountMode}
                      onChange={(_, val: DiscountMode | null) => {
                        if (!val) return;
                        setDiscountMode(val);
                        if (val === 'none') {
                          setDiscountValue(0);
                        } else if (val === 'target_total' && summary) {
                          setDiscountValue(Math.round(summary.total));
                        } else {
                          setDiscountValue(0);
                        }
                      }}
                      sx={{ mb: 1 }}
                    >
                      <ToggleButton value="none" sx={{ py: 0.25, fontSize: '0.72rem' }}>Không</ToggleButton>
                      <ToggleButton value="percent" sx={{ py: 0.25, fontSize: '0.72rem' }}>Giảm %</ToggleButton>
                      <ToggleButton value="fixed" sx={{ py: 0.25, fontSize: '0.72rem' }}>Giảm tiền</ToggleButton>
                      <ToggleButton value="target_total" sx={{ py: 0.25, fontSize: '0.72rem' }}>Chốt giá</ToggleButton>
                    </ToggleButtonGroup>

                    {discountMode !== 'none' && (
                      <TextField
                        fullWidth
                        size="small"
                        type="number"
                        label={
                          discountMode === 'percent'
                            ? 'Chiết khấu (%)'
                            : discountMode === 'fixed'
                            ? 'Số tiền giảm (VND)'
                            : 'Tổng tiền chốt (VND)'
                        }
                        value={discountValue}
                        onChange={(e) => setDiscountValue(Math.max(0, Number(e.target.value)))}
                        slotProps={{
                          htmlInput: {
                            min: 0,
                            max: discountMode === 'percent' ? 100 : undefined,
                            step: discountMode === 'percent' ? 1 : 10000,
                          },
                        }}
                        sx={{ mb: 0.75 }}
                      />
                    )}

                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexWrap: 'wrap' }}>
                      <Typography variant="caption" color="text.secondary">
                        Làm tròn nhanh:
                      </Typography>
                      {[
                        { label: '10k', step: 10000 },
                        { label: '50k', step: 50000 },
                        { label: '100k', step: 100000 },
                      ].map((opt) => (
                        <Chip
                          key={opt.step}
                          size="small"
                          variant="outlined"
                          label={opt.label}
                          onClick={() => handleQuickRound(opt.step)}
                          sx={{ height: 22, fontSize: '0.72rem' }}
                        />
                      ))}
                    </Box>
                  </Box>
                )}

                {/* Shipping */}
                <TextField
                  fullWidth
                  size="small"
                  label={t.summary.shipping}
                  type="number"
                  value={shipping}
                  onChange={(e) => setShipping(Math.max(0, Number(e.target.value)))}
                  slotProps={{ htmlInput: { min: 0, step: 10000 } }}
                />
              </Box>

              <Divider sx={{ my: 1.5 }} />

              {/* Totals Breakdown (anti-DOM-leak masked in Web Guest / PendingZalo mode) */}
              {guestRestricted ? (
                <Box
                  data-testid="summary-guest-unlock-card"
                  sx={{
                    p: 1.75,
                    borderRadius: 2,
                    bgcolor: '#FFF8EB',
                    border: '1.5px solid #F59E0B',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 1.25,
                  }}
                >
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Typography variant="body2">Chiết khấu:</Typography>
                      <GuestLockedPriceBadge compact testId="summary-masked-discount" />
                    </Box>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Typography variant="body2">{t.summary.subtotal}:</Typography>
                      <GuestLockedPriceBadge compact testId="summary-masked-subtotal" />
                    </Box>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Typography variant="body2">{t.summary.tax} ({taxRate}%):</Typography>
                      <GuestLockedPriceBadge compact testId="summary-masked-tax" />
                    </Box>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mt: 0.25 }}>
                      <Typography variant="subtitle1" fontWeight="bold">{t.summary.grandTotal}:</Typography>
                      <GuestLockedPriceBadge compact testId="summary-masked-total" />
                    </Box>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Typography variant="body2" color="warning.dark" fontWeight="medium">
                        Đặt cọc ({depositPercent}%):
                      </Typography>
                      <GuestLockedPriceBadge compact testId="summary-masked-deposit" />
                    </Box>
                  </Box>

                  <Divider />

                  <Typography variant="body2" sx={{ fontWeight: 700, color: '#92400E', lineHeight: 1.45 }}>
                    {guestMode === 'pending_zalo'
                      ? isVi
                        ? 'Tài khoản đang chờ Admin duyệt Zalo 0377.472.967 để xem báo giá chi tiết & xuất file.'
                        : 'Awaiting Zalo 0377.472.967 approval to view detailed pricing & export files.'
                      : isVi
                        ? 'Vui lòng đăng ký qua SĐT Zalo (Miễn phí trải nghiệm sớm - Đầy đủ tính năng) để xem báo giá chi tiết & xuất file'
                        : 'Please sign up via Zalo phone (Free Early Access — Full Features) to view detailed pricing & export files'}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {isVi
                      ? 'Bản nháp & kết quả xếp phôi hiện tại của bạn được giữ nguyên 100% và tự động mở khóa ngay sau khi kích hoạt.'
                      : 'Your current quote draft and nesting layout are 100% preserved and unlock immediately once activated.'}
                  </Typography>
                  <Button
                    variant="contained"
                    color="warning"
                    fullWidth
                    startIcon={<LockOpenIcon />}
                    onClick={() => openWebAuthModal({ initialTab: 'register', reason: 'view_price' })}
                    data-testid="summary-guest-register-btn"
                    sx={{ fontWeight: 700 }}
                  >
                    {guestMode === 'pending_zalo'
                      ? isVi
                        ? 'Mở mã & QR kích hoạt Zalo'
                        : 'Open Zalo Activation Code & QR'
                      : isVi
                        ? 'Đăng ký Miễn phí trải nghiệm sớm qua Zalo'
                        : 'Free Early Access via Zalo Phone'}
                  </Button>
                </Box>
              ) : (
                <>
                  <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                    {summary.minimumOrderAdjustment && summary.minimumOrderAdjustment > 0 ? (
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', color: 'info.dark' }}>
                        <Typography variant="body2">Phụ thu đơn tối thiểu:</Typography>
                        <Typography variant="body2" fontWeight="medium">
                          +{formatCurrency(summary.minimumOrderAdjustment)}
                        </Typography>
                      </Box>
                    ) : null}
                    {summary.discountAmount && summary.discountAmount > 0 ? (
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', color: 'success.main' }}>
                        <Typography variant="body2">
                          Chiết khấu{summary.discountPercent ? ` (${summary.discountPercent}%)` : ''}:
                        </Typography>
                        <Typography variant="body2" fontWeight="medium">
                          -{formatCurrency(summary.discountAmount)}
                        </Typography>
                      </Box>
                    ) : null}
                    <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                      <Typography variant="body2">{t.summary.subtotal}:</Typography>
                      <Typography variant="body2">{formatCurrency(summary.subtotal)}</Typography>
                    </Box>
                    <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                      <Typography variant="body2">{t.summary.tax} ({taxRate}%):</Typography>
                      <Typography variant="body2">{formatCurrency(summary.tax)}</Typography>
                    </Box>
                    {summary.roundingAdjustment && Math.abs(summary.roundingAdjustment) >= 1 ? (
                      <Box sx={{ display: 'flex', justifyContent: 'space-between' }}>
                        <Typography variant="body2" color="text.secondary">Điều chỉnh làm tròn:</Typography>
                        <Typography variant="body2" color="text.secondary">
                          +{formatCurrency(summary.roundingAdjustment)}
                        </Typography>
                      </Box>
                    ) : null}
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.5 }}>
                      <Typography variant="h6">{t.summary.grandTotal}:</Typography>
                      <Typography variant="h6" color="primary" fontWeight="bold">
                        {formatCurrency(summary.total)}
                      </Typography>
                    </Box>
                    {summary.depositAmount && summary.depositAmount > 0 ? (
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', color: 'warning.dark' }}>
                        <Typography variant="body2" fontWeight="medium">
                          Đặt cọc ({depositPercent}%):
                        </Typography>
                        <Typography variant="body2" fontWeight="bold">
                          {formatCurrency(summary.depositAmount)}
                        </Typography>
                      </Box>
                    ) : null}
                  </Box>

                  {/* Deposit & VietQR Toggle */}
                  <Box sx={{ mt: 1.25, p: 1, border: '1px solid', borderColor: 'divider', borderRadius: 1 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 0.5 }}>
                      <Typography variant="caption" fontWeight="bold" sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
                        <QrCode2Icon fontSize="inherit" color="primary" />
                        VietQR & Đặt cọc trên PDF
                      </Typography>
                      <Tooltip
                        title={
                          bankConfigured
                            ? 'In mã QR chuyển khoản NAPAS 24/7 vào chân báo giá PDF'
                            : 'Cần nhập Ngân hàng & STK trong Cài đặt → Công ty trước'
                        }
                      >
                        <span>
                          <Switch
                            size="small"
                            checked={includeVietQr && bankConfigured}
                            disabled={!bankConfigured}
                            onChange={(e) => setIncludeVietQr(e.target.checked)}
                          />
                        </span>
                      </Tooltip>
                    </Box>
                    <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                      {DEPOSIT_PRESETS.map((pct) => (
                        <Chip
                          key={pct}
                          size="small"
                          label={pct === 0 ? 'Không cọc' : pct === 100 ? '100%' : `Cọc ${pct}%`}
                          color={depositPercent === pct ? 'primary' : 'default'}
                          variant={depositPercent === pct ? 'filled' : 'outlined'}
                          onClick={() => setDepositPercent(pct)}
                          sx={{ height: 22, fontSize: '0.72rem' }}
                        />
                      ))}
                    </Box>
                    {!bankConfigured && (
                      <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                        Chưa cấu hình STK — vào{' '}
                        <Box
                          component="span"
                          sx={{ color: 'primary.main', cursor: 'pointer', textDecoration: 'underline' }}
                          onClick={() => navigate('/settings')}
                        >
                          Cài đặt → Công ty
                        </Box>{' '}
                        để bật VietQR.
                      </Typography>
                    )}
                  </Box>
                </>
              )}

              <Divider sx={{ my: 1.5 }} />

              {/* Notes */}
              <TextField
                fullWidth
                multiline
                rows={2}
                size="small"
                label="Ghi chú báo giá"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Tiến độ giao hàng, điều kiện thanh toán..."
              />

              <Divider sx={{ my: 1.5 }} />

              {/* Primary Export & Quick Actions */}
              <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                <SmartHintTooltip hintId="summary.saveAndPdf" wrapDisabled fullWidth placement="top">
                  <Button
                    variant={guestRestricted ? 'outlined' : 'contained'}
                    size="large"
                    fullWidth
                    startIcon={
                      guestRestricted ? (
                        <LockOutlinedIcon />
                      ) : loading ? (
                        <CircularProgress size={18} color="inherit" />
                      ) : (
                        <SaveIcon />
                      )
                    }
                    onClick={handleSave}
                    disabled={loading}
                    color={guestRestricted ? 'warning' : 'primary'}
                    data-testid="summary-save-pdf-btn"
                  >
                    {loading
                      ? (currentQuoteId ? 'Đang cập nhật...' : 'Đang lưu...')
                      : (currentQuoteId ? 'Cập nhật & Xuất PDF' : 'Lưu & Xuất PDF')
                    }
                  </Button>
                </SmartHintTooltip>

                <Box sx={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 1 }}>
                  <SmartHintTooltip hintId="summary.copyZalo" wrapDisabled fullWidth placement="top">
                    <Button
                      variant="outlined"
                      color={guestRestricted ? 'warning' : 'success'}
                      size="small"
                      fullWidth
                      startIcon={guestRestricted ? <LockOutlinedIcon fontSize="small" /> : <ContentCopyIcon />}
                      onClick={handleCopyZalo}
                      data-testid="summary-copy-zalo-btn"
                    >
                      {t.summary.copyZalo}
                    </Button>
                  </SmartHintTooltip>
                  <SmartHintTooltip hintId="summary.exportExcel" wrapDisabled fullWidth placement="top">
                    <Button
                      variant="outlined"
                      color={guestRestricted ? 'warning' : 'info'}
                      size="small"
                      fullWidth
                      startIcon={
                        guestRestricted ? (
                          <LockOutlinedIcon fontSize="small" />
                        ) : exportingExcel ? (
                          <CircularProgress size={14} />
                        ) : (
                          <TableViewIcon />
                        )
                      }
                      onClick={handleExportExcel}
                      disabled={exportingExcel}
                      data-testid="summary-export-excel-btn"
                    >
                      {t.summary.exportExcel}
                    </Button>
                  </SmartHintTooltip>
                </Box>

                <SmartHintTooltip hintId="summary.exportJobSheet" wrapDisabled fullWidth placement="top">
                  <Button
                    variant="outlined"
                    color={guestRestricted ? 'warning' : 'secondary'}
                    size="small"
                    fullWidth
                    startIcon={
                      guestRestricted ? (
                        <LockOutlinedIcon fontSize="small" />
                      ) : exportingJobSheet ? (
                        <CircularProgress size={14} />
                      ) : (
                        <AssignmentOutlinedIcon />
                      )
                    }
                    onClick={handleExportJobSheet}
                    disabled={exportingJobSheet}
                    data-testid="summary-export-jobsheet-btn"
                  >
                    {exportingJobSheet ? t.nesting.exportingJobSheet : t.nesting.exportJobSheet}
                  </Button>
                </SmartHintTooltip>

                <SmartHintTooltip hintId="summary.editCost" wrapDisabled fullWidth placement="top">
                  <Button
                    variant="text"
                    color={guestRestricted ? 'warning' : 'primary'}
                    size="small"
                    fullWidth
                    startIcon={guestRestricted ? <LockOutlinedIcon fontSize="small" /> : <MonetizationOnIcon />}
                    onClick={handleOpenEditCost}
                    data-testid="summary-edit-cost-btn"
                  >
                    {t.summary.editCostBreakdown}
                  </Button>
                </SmartHintTooltip>
              </Box>

              {success && (
                <Alert severity="success" icon={<CheckCircleIcon />} sx={{ mt: 1.5 }}>
                  {currentQuoteId ? 'Đã cập nhật và xuất báo giá PDF!' : 'Đã lưu và xuất báo giá PDF!'}
                </Alert>
              )}

              {error && (
                <Alert severity="error" sx={{ mt: 1.5 }}>
                  {error}
                </Alert>
              )}
            </CardContent>
          </Card>
        </Grid>

        {/* Right: Parts Table */}
        <Grid size={{ xs: 12, md: 7, lg: 8 }} sx={{ height: { md: '100%' }, minHeight: 0 }}>
          <Card sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
            <CardContent sx={{ flexGrow: 1, display: 'flex', flexDirection: 'column', minHeight: 0, p: { xs: 1.5, xl: 2 } }}>
              <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: 1 }}>
                <Typography variant="h6">
                  {t.summary.parts} ({files.length})
                </Typography>
                {customerSuppliedMaterial && (
                  <Chip size="small" color="warning" label={t.summary.customerSuppliedTag} />
                )}
              </Box>

              <TableContainer component={Paper} variant="outlined" sx={{ flexGrow: 1 }}>
                <Table size="small" stickyHeader sx={{ '& th, & td': { px: { xs: 0.75, xl: 1.5 } } }}>
                  <TableHead>
                    <TableRow>
                      <TableCell width={52}>Hình</TableCell>
                      <TableCell>Tên chi tiết</TableCell>
                      <TableCell align="center" width={36}>SL</TableCell>
                      <TableCell width={86}>Vật liệu</TableCell>
                      {showFabInQuote ? (
                        <>
                          <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>ĐG GC</TableCell>
                          <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>TT GC</TableCell>
                        </>
                      ) : (
                        <>
                          <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{t.summary.unitPrice}</TableCell>
                          <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>{t.summary.combinedPrice}</TableCell>
                        </>
                      )}
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {files.map((file) => {
                      const combinedLine =
                        (file.totalFabricationCost || 0) +
                        (materialAllocationMap.get(file.id) || 0);
                      return (
                        <TableRow key={file.id} hover>
                          <TableCell>
                            <Box
                              sx={{
                                width: 42,
                                height: 42,
                                border: '1px solid #eee',
                                borderRadius: 1,
                                overflow: 'hidden',
                              }}
                            >
                              {file.partPolygon ? (
                                <PartThumbnail
                                  exterior={file.partPolygon.exterior}
                                  holes={file.partPolygon.holes}
                                  internalLines={file.partPolygon.internalLines}
                                  boundingBox={file.partPolygon.boundingBox}
                                  size={42}
                                />
                              ) : (
                                <DxfThumbnail filePath={file.path} size={42} version={file.editVersion} />
                              )}
                            </Box>
                          </TableCell>
                          <TableCell sx={{ maxWidth: { xs: 138, xl: 185 } }}>
                            <Tooltip title={file.name}>
                              <Typography variant="body2" fontWeight="medium" noWrap>
                                {file.name}
                              </Typography>
                            </Tooltip>
                            {file.metadata?.dimensions && (
                              <Typography variant="caption" color="text.secondary" noWrap display="block">
                                {file.metadata.dimensions.width.toFixed(0)} ×{' '}
                                {file.metadata.dimensions.height.toFixed(0)} mm
                                {(file.sheetMetalMeta?.manualBendStrokesOverride ??
                                  file.sheetMetalMeta?.effectiveBendStrokes ??
                                  0) > 0
                                  ? ` · ${isVi ? 'Chấn' : 'Bends'}: ${
                                      file.sheetMetalMeta?.manualBendStrokesOverride ??
                                      file.sheetMetalMeta?.effectiveBendStrokes
                                    }`
                                  : ''}
                              </Typography>
                            )}
                          </TableCell>
                          <TableCell align="center">{file.quantity}</TableCell>
                          <TableCell>
                            <Typography variant="caption" display="block" fontWeight="medium" noWrap>
                              {file.materialGroup || file.material?.name || 'N/A'}
                            </Typography>
                            <Typography variant="caption" color="text.secondary" noWrap>
                              {(file.materialGrade || file.material?.grade || '')}{' '}
                              {file.materialThickness || file.material?.thickness
                                ? `${file.materialThickness || file.material?.thickness}mm`
                                : ''}
                            </Typography>
                          </TableCell>
                          {guestRestricted ? (
                            <>
                              <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                <GuestLockedPriceBadge compact testId="summary-masked-part-unit" />
                              </TableCell>
                              <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                <GuestLockedPriceBadge compact testId="summary-masked-part-total" />
                              </TableCell>
                            </>
                          ) : showFabInQuote ? (
                            <>
                              <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                {formatCurrency(file.unitFabricationCost || 0)}
                              </TableCell>
                              <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                <Typography variant="body2" fontWeight="medium">
                                  {formatCurrency(file.totalFabricationCost || 0)}
                                </Typography>
                              </TableCell>
                            </>
                          ) : (
                            <>
                              <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                {formatCurrency(file.quantity > 0 ? combinedLine / file.quantity : combinedLine)}
                              </TableCell>
                              <TableCell align="right" sx={{ whiteSpace: 'nowrap' }}>
                                <Typography variant="body2" fontWeight="medium">
                                  {formatCurrency(combinedLine)}
                                </Typography>
                              </TableCell>
                            </>
                          )}
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>

              {/* Live Offline VietQR Deposit Preview + Summary Row (hidden completely in Web Guest / PendingZalo mode) */}
              {!guestRestricted && includeVietQr && bankConfigured && vietQrDataUrl && (
                <Box
                  sx={{
                    mt: 1.5,
                    p: 1.5,
                    borderRadius: 1.5,
                    border: '1px solid',
                    borderColor: 'primary.light',
                    bgcolor: 'rgba(2, 136, 209, 0.05)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 2,
                    flexWrap: 'wrap',
                  }}
                >
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.75 }}>
                    <Box
                      component="img"
                      src={vietQrDataUrl}
                      alt="VietQR NAPAS 247"
                      sx={{
                        width: 92,
                        height: 92,
                        borderRadius: 1,
                        border: '1px solid #e0e0e0',
                        bgcolor: '#fff',
                        p: 0.5,
                        flexShrink: 0,
                      }}
                    />
                    <Box>
                      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 0.25 }}>
                        <Chip size="small" color="primary" label="VietQR NAPAS 247 • Offline" sx={{ height: 20, fontSize: '0.68rem', fontWeight: 'bold' }} />
                      </Box>
                      <Typography variant="body2" fontWeight="bold">
                        {resolveBankShortName(appSettings?.bank_bin, appSettings?.bank_name)} &bull; {appSettings?.bank_account_no}
                      </Typography>
                      {appSettings?.bank_account_name && (
                        <Typography variant="caption" color="text.secondary" display="block">
                          Chủ TK: <strong>{appSettings.bank_account_name}</strong>
                        </Typography>
                      )}
                      <Typography variant="caption" color="warning.dark" fontWeight="bold" display="block" sx={{ mt: 0.25 }}>
                        {depositPercent > 0 && summary.depositAmount
                          ? `Số tiền quét cọc (${depositPercent}%): ${formatCurrency(summary.depositAmount)}`
                          : `Số tiền thanh toán (100%): ${formatCurrency(summary.total)}`}
                      </Typography>
                    </Box>
                  </Box>

                  <Box sx={{ textAlign: 'right', ml: 'auto' }}>
                    <Typography variant="body2">
                      {t.summary.totalQuantity}: <strong>{files.reduce((sum, f) => sum + f.quantity, 0)}</strong>
                    </Typography>
                    <Typography variant="subtitle1" color="primary" fontWeight="bold">
                      {t.summary.grandTotal}: {formatCurrency(summary.total)}
                    </Typography>
                  </Box>
                </Box>
              )}

              {(guestRestricted || !(includeVietQr && bankConfigured && vietQrDataUrl)) && (
                <Box sx={{ mt: 1.5, display: 'flex', justifyContent: 'flex-end', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
                  <Typography variant="body2">
                    {t.summary.totalQuantity}: <strong>{files.reduce((sum, f) => sum + f.quantity, 0)}</strong>
                  </Typography>
                  <Typography
                    variant="body2"
                    color="primary"
                    component="div"
                    sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
                  >
                    {t.summary.grandTotal}:{' '}
                    {guestRestricted ? (
                      <GuestLockedPriceBadge testId="summary-masked-footer-total" />
                    ) : (
                      <strong>{formatCurrency(summary.total)}</strong>
                    )}
                  </Typography>
                </Box>
              )}
            </CardContent>
          </Card>
        </Grid>
      </Grid>

      {/* Notification snackbar */}
      <Snackbar
        open={Boolean(toastMessage)}
        autoHideDuration={3000}
        onClose={() => setToastMessage(null)}
        message={toastMessage || ''}
      />

      {/* Edit Cost Panel */}
      <EditCostPanel
        open={!guestRestricted && showEditCost}
        onClose={() => setShowEditCost(false)}
        onApply={(state) => {
          const currentFiles = useQuoteStore.getState().files;
          for (const file of currentFiles) {
            let fabAdj: number | null = null;
            let bendAdj: number | null = null;
            for (const g of state.groups) {
              for (const item of g.items) {
                if (item.id === `fab-${file.id}`) fabAdj = item.adjustedCost;
                else if (item.id === `bend-${file.id}`) bendAdj = item.adjustedCost;
              }
            }
            if (fabAdj !== null || bendAdj !== null) {
              const totalFab = Math.round(((fabAdj || 0) + (bendAdj || 0)) * 100) / 100;
              const unitFab =
                file.quantity > 0 ? Math.round((totalFab / file.quantity) * 100) / 100 : totalFab;
              updateFile(file.id, {
                totalFabricationCost: totalFab,
                unitFabricationCost: unitFab,
                ...(bendAdj !== null ? { bendingCost: Math.round(bendAdj * 100) / 100 } : {}),
              });
            }
          }
        }}
      />
    </Box>
  );
}
