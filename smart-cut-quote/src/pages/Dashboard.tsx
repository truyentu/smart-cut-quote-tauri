/**
 * Dashboard page - Stage 0
 * Project overview with draft quotes, active quotes, and customer analytics
 */

import { useState, useEffect } from 'react';
import { Box, Typography, Button, Divider, Paper, Stack, CircularProgress } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import AddIcon from '@mui/icons-material/Add';
import AutoFixHighIcon from '@mui/icons-material/AutoFixHigh';
import ArchitectureIcon from '@mui/icons-material/Architecture';
import LockOpenIcon from '@mui/icons-material/LockOpen';
import WidgetsOutlinedIcon from '@mui/icons-material/WidgetsOutlined';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import { useI18n } from '../i18n';
import QuoteGrid from '../components/Dashboard/QuoteGrid';
import CustomerAnalytics from '../components/Dashboard/CustomerAnalytics';
import ExpiringQuotesAlert from '../components/Dashboard/ExpiringQuotesAlert';
import BackupReminderBanner from '../components/Dashboard/BackupReminderBanner';
import TaskList from '../components/Tasks/TaskList';
import NewQuoteDialog from '../components/Dialogs/NewQuoteDialog';
import QuickPartDialog from '../components/QuickPart/QuickPartDialog';
import { PhotoToCadModal } from '../features/photo-to-cad/components/PhotoToCadModal';
import { useQuoteStore } from '../stores/quoteStore';
import { DashboardQuote } from '../data/mockData';
import type { QuoteStatus, ProductionStatus } from '../types/quote';
import { loadThreeSamplePartsIntoQuote } from '../services/guestSamplePartsService';
import { openWebAuthModal, useWebGuestMode } from '../services/webGuestMode';
import { useResponsiveLayout } from '../hooks/useResponsiveLayout';
import SmartHintTooltip from '../components/Common/SmartHintTooltip';

export default function Dashboard({
  readOnlyExpired = false,
  onOpenAccountDialog,
}: {
  readOnlyExpired?: boolean;
  onOpenAccountDialog?: () => void;
} = {}) {
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const navigate = useNavigate();
  const guestMode = useWebGuestMode();
  const isGuestRestricted = guestMode !== 'none';
  const { isMobile } = useResponsiveLayout();
  const [newQuoteOpen, setNewQuoteOpen] = useState(false);
  const [quickPartOpen, setQuickPartOpen] = useState(false);
  const [photoCadOpen, setPhotoCadOpen] = useState(false);
  const [loadingSamples, setLoadingSamples] = useState(false);
  const savedQuotes = useQuoteStore((state) => state.savedQuotes);
  const loadAllSavedQuotes = useQuoteStore((state) => state.loadAllSavedQuotes);

  // Load saved quotes on mount & when cloud sync hydrates remote DB
  useEffect(() => {
    loadAllSavedQuotes();
    const handleHydrated = () => {
      void loadAllSavedQuotes();
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('smartcut-cloud-hydrated', handleHydrated);
    }
    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('smartcut-cloud-hydrated', handleHydrated);
      }
    };
  }, [loadAllSavedQuotes]);

  // Convert saved quotes to dashboard format
  const dashboardQuotes: DashboardQuote[] = savedQuotes.map((q) => ({
    id: q.id,
    quoteNo: q.quoteNumber,
    clientName: q.clientName,
    clientPhone: q.clientPhone,
    company: q.company,
    amount: q.summary?.total || q.total || 0,
    status: (q.status || 'draft') as QuoteStatus,
    productionStatus: (q.productionStatus || null) as ProductionStatus,
    shopStage: q.shopStage || null,
    deliveryDueDate: q.deliveryDueDate || null,
    paidAmount: q.paidAmount || 0,
    paymentMethod: q.paymentMethod || null,
    paymentNote: q.paymentNote || null,
    extraCost: q.extraCost || 0,
    extraCostNote: q.extraCostNote || null,
    date: q.createdAt.toLocaleDateString('en-AU'),
    createdBy: 'ADMIN',
  }));

  // All Quotes with priority sorting (limit 100)
  // Priority order: Accepted → In Production → Sent → Draft → Rejected → Completed
  const activeQuotes = dashboardQuotes
    .sort((a, b) => {
      const getPriority = (quote: DashboardQuote): number => {
        // Priority 1: Accepted waiting for production
        if (quote.status === 'accepted' && !quote.productionStatus) return 1;
        // Priority 2: In production
        if (quote.productionStatus === 'in_production') return 2;
        // Priority 3: Sent (waiting client response)
        if (quote.status === 'sent') return 3;
        // Priority 4: Draft
        if (quote.status === 'draft') return 4;
        // Priority 5: Rejected
        if (quote.status === 'rejected') return 5;
        // Priority 6: Completed
        if (quote.productionStatus === 'completed') return 6;
        return 7;
      };

      return getPriority(a) - getPriority(b);
    })
    .slice(0, 100);

  const handleNewQuote = () => {
    if (readOnlyExpired) {
      onOpenAccountDialog?.();
      return;
    }
    setNewQuoteOpen(true);
  };

  const handleNext = () => {
    setNewQuoteOpen(false);
    // Navigate to File Upload page (Stage 3)
    navigate('/upload');
  };

  const handleTrySampleParts = async () => {
    if (loadingSamples) return;
    setLoadingSamples(true);
    try {
      await loadThreeSamplePartsIntoQuote();
      navigate('/upload');
    } catch (err) {
      console.error('Failed to load sample DXF parts:', err);
    } finally {
      setLoadingSamples(false);
    }
  };

  if (isMobile) {
    return (
      <Box data-testid="dashboard-mobile-view" sx={{ pb: 2 }}>
        {/* Compact Mobile Top Header */}
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 1, mb: 1.5 }}>
          <Typography variant="h6" sx={{ fontWeight: 800, fontSize: '1.1rem' }}>
            {t.dashboard.title}
          </Typography>
          <Button
            variant="contained"
            color="primary"
            size="small"
            startIcon={<AddIcon />}
            onClick={handleNewQuote}
            disabled={readOnlyExpired}
            data-testid="dashboard-new-quote-btn"
            sx={{ minHeight: 40, fontWeight: 700, borderRadius: 2, px: 1.5, whiteSpace: 'nowrap' }}
          >
            {t.dashboard.newQuote}
          </Button>
        </Box>

        {/* Compact Mobile Guest Quick-Start Card */}
        {isGuestRestricted && (
          <Paper
            variant="outlined"
            data-testid="dashboard-guest-quickstart"
            sx={{
              p: 1.5,
              mb: 1.5,
              borderRadius: 2.5,
              borderColor: '#F59E0B',
              bgcolor: '#FFFBEB',
            }}
          >
            <Typography variant="subtitle2" sx={{ fontWeight: 800, color: '#92400E', mb: 0.5 }}>
              {isVi
                ? 'Dùng thử ngay — Không cần đăng nhập!'
                : 'Try SmartCut right now — No signup!'}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.25, lineHeight: 1.45 }}>
              {isVi
                ? 'Tải 3 chi tiết mẫu chạy thử Xếp phôi hoặc chọn file .DXF/.DWG từ điện thoại. Đăng ký qua Zalo để mở khóa Miễn phí trải nghiệm sớm - Đầy đủ tính năng.'
                : 'Load 3 sample DXF parts to test Nesting right away. Register via Zalo for Free Early Access — Full Features.'}
            </Typography>
            <Stack spacing={1}>
              <Button
                fullWidth
                variant="contained"
                color="warning"
                startIcon={
                  loadingSamples ? (
                    <CircularProgress size={16} color="inherit" />
                  ) : (
                    <AutoFixHighIcon />
                  )
                }
                disabled={loadingSamples}
                onClick={() => void handleTrySampleParts()}
                data-testid="dashboard-load-sample-parts-btn"
                sx={{ minHeight: 44, fontWeight: 700, borderRadius: 2 }}
              >
                {loadingSamples
                  ? isVi
                    ? 'Đang tải mẫu...'
                    : 'Loading samples...'
                  : isVi
                    ? 'Tải 3 chi tiết mẫu chạy thử'
                    : 'Load 3 Sample Parts'}
              </Button>
              <Button
                fullWidth
                variant="outlined"
                color="inherit"
                startIcon={<LockOpenIcon />}
                onClick={() => openWebAuthModal({ initialTab: 'register', reason: 'header_cta' })}
                data-testid="dashboard-guest-register-btn"
                sx={{ minHeight: 40, fontWeight: 600, borderRadius: 2, bgcolor: '#FFFFFF' }}
              >
                {guestMode === 'pending_zalo'
                  ? isVi
                    ? 'Xem mã SC-XXXX & Mở Zalo'
                    : 'View Zalo Code'
                  : isVi
                    ? 'Miễn phí trải nghiệm sớm (Zalo)'
                    : 'Free Early Access (Zalo)'}
              </Button>
            </Stack>
          </Paper>
        )}

        {/* 3 Quick Touch Shortcuts */}
        <Box
          data-testid="dashboard-mobile-shortcuts"
          sx={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: 1,
            mb: 2,
          }}
        >
          <Paper
            component="button"
            type="button"
            variant="outlined"
            onClick={() => setQuickPartOpen(true)}
            data-testid="dashboard-mobile-shortcut-quickpart"
            sx={{
              p: 1.25,
              borderRadius: 2.5,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 0.6,
              minHeight: 78,
              bgcolor: '#F8FAFC',
              borderColor: '#E2E8F0',
              cursor: 'pointer',
              textAlign: 'center',
              '&:active': { bgcolor: '#EFF6FF', borderColor: '#2563EB' },
            }}
          >
            <WidgetsOutlinedIcon sx={{ fontSize: 22, color: '#7C3AED' }} />
            <Typography variant="caption" sx={{ fontWeight: 700, color: '#0F172A', lineHeight: 1.2 }}>
              {isVi ? 'Chi tiết chuẩn' : 'Quick Parts'}
            </Typography>
          </Paper>

          <Paper
            component="button"
            type="button"
            variant="outlined"
            onClick={() => setPhotoCadOpen(true)}
            data-testid="dashboard-mobile-shortcut-photocad"
            sx={{
              p: 1.25,
              borderRadius: 2.5,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 0.6,
              minHeight: 78,
              bgcolor: '#F8FAFC',
              borderColor: '#E2E8F0',
              cursor: 'pointer',
              textAlign: 'center',
              '&:active': { bgcolor: '#EFF6FF', borderColor: '#2563EB' },
            }}
          >
            <PhotoCameraIcon sx={{ fontSize: 22, color: '#0284C7' }} />
            <Typography variant="caption" sx={{ fontWeight: 700, color: '#0F172A', lineHeight: 1.2 }}>
              {isVi ? 'Chụp ảnh CAD' : 'Photo CAD'}
            </Typography>
          </Paper>

          <Paper
            component="button"
            type="button"
            variant="outlined"
            onClick={() => navigate('/cad')}
            data-testid="dashboard-open-minicad-btn"
            sx={{
              p: 1.25,
              borderRadius: 2.5,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 0.6,
              minHeight: 78,
              bgcolor: '#F8FAFC',
              borderColor: '#E2E8F0',
              cursor: 'pointer',
              textAlign: 'center',
              '&:active': { bgcolor: '#EFF6FF', borderColor: '#2563EB' },
            }}
          >
            <ArchitectureIcon sx={{ fontSize: 22, color: '#2563EB' }} />
            <Typography variant="caption" sx={{ fontWeight: 700, color: '#0F172A', lineHeight: 1.2 }}>
              MiniCAD
            </Typography>
          </Paper>
        </Box>

        <ExpiringQuotesAlert />
        <BackupReminderBanner savedQuotesCount={savedQuotes.length} />

        {/* Quotes List (Vertical Mobile Cards inside QuoteGrid) */}
        <Box sx={{ mb: 2.5 }}>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1 }}>
            {t.dashboard.allQuotes} ({activeQuotes.length})
          </Typography>
          <QuoteGrid title={t.dashboard.allQuotes} data={activeQuotes} readOnly={readOnlyExpired} />
        </Box>

        {/* Tasks */}
        <Box sx={{ mb: 2.5 }}>
          <TaskList readOnly={readOnlyExpired} />
        </Box>

        {/* Customer Analytics */}
        <Box>
          <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 1 }}>
            {t.dashboard.customerAnalytics}
          </Typography>
          <CustomerAnalytics />
        </Box>

        <NewQuoteDialog open={newQuoteOpen} onClose={() => setNewQuoteOpen(false)} onNext={handleNext} />
        <QuickPartDialog
          open={quickPartOpen}
          onClose={() => setQuickPartOpen(false)}
          onPartAdded={() => {
            setQuickPartOpen(false);
            navigate('/upload');
          }}
        />
        <PhotoToCadModal
          open={photoCadOpen}
          onClose={() => setPhotoCadOpen(false)}
          origin="/upload"
          onAddedToQuote={() => {
            setPhotoCadOpen(false);
            navigate('/upload');
          }}
        />
      </Box>
    );
  }

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 3 }}>
        <Typography variant="h4">{t.dashboard.title}</Typography>
        <SmartHintTooltip hintId="dashboard.newQuote" wrapDisabled placement="left">
          <Button
            variant="contained"
            color="primary"
            startIcon={<AddIcon />}
            onClick={handleNewQuote}
            disabled={readOnlyExpired}
            data-testid="dashboard-new-quote-btn"
          >
            {t.dashboard.newQuote}
          </Button>
        </SmartHintTooltip>
      </Box>

      {/* Web SaaS Guest Quick-Start Card */}
      {isGuestRestricted && (
        <Paper
          variant="outlined"
          data-testid="dashboard-guest-quickstart"
          sx={{
            p: { xs: 2, sm: 2.5 },
            mb: 3,
            borderRadius: 2,
            borderColor: '#F59E0B',
            bgcolor: '#FFFBEB',
          }}
        >
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            alignItems={{ xs: 'flex-start', md: 'center' }}
            justifyContent="space-between"
          >
            <Box>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, color: '#92400E' }}>
                {isVi
                  ? 'Trải nghiệm ngay SmartCut Web — Không cần đăng nhập trước!'
                  : 'Try SmartCut Web right now — No signup required!'}
              </Typography>
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
                {isVi
                  ? 'Tải file .DXF/.DWG thật hoặc dùng 3 chi tiết mẫu có sẵn để chạy thử Xếp phôi tự động & vẽ MiniCAD 2D. Đăng ký qua SĐT Zalo bất cứ lúc nào để mở khóa Miễn phí trải nghiệm sớm - Đầy đủ tính năng (giữ nguyên bản nháp đang làm).'
                  : 'Upload real .DXF/.DWG files or load 3 built-in sample parts to test Nesting & MiniCAD 2D immediately. Register via Zalo phone anytime for Free Early Access — Full Features without losing your draft.'}
              </Typography>
            </Box>
            <Stack direction="row" spacing={1} sx={{ flexShrink: 0, flexWrap: 'wrap' }} useFlexGap>
              <SmartHintTooltip hintId="dashboard.loadSamples" wrapDisabled placement="bottom">
                <Button
                  variant="contained"
                  color="warning"
                  startIcon={
                    loadingSamples ? (
                      <CircularProgress size={16} color="inherit" />
                    ) : (
                      <AutoFixHighIcon />
                    )
                  }
                  disabled={loadingSamples}
                  onClick={() => void handleTrySampleParts()}
                  data-testid="dashboard-load-sample-parts-btn"
                  sx={{ fontWeight: 700 }}
                >
                  {loadingSamples
                    ? isVi
                      ? 'Đang tải mẫu...'
                      : 'Loading samples...'
                    : isVi
                      ? 'Tải 3 chi tiết mẫu chạy thử'
                      : 'Load 3 Sample Parts'}
                </Button>
              </SmartHintTooltip>
              <SmartHintTooltip hintId="dashboard.openMiniCad" placement="bottom">
                <Button
                  variant="outlined"
                  color="primary"
                  startIcon={<ArchitectureIcon />}
                  onClick={() => navigate('/cad')}
                  data-testid="dashboard-open-minicad-btn"
                >
                  {isVi ? 'Mở MiniCAD 2D' : 'Open MiniCAD 2D'}
                </Button>
              </SmartHintTooltip>
              <Button
                variant="outlined"
                color="inherit"
                startIcon={<LockOpenIcon />}
                onClick={() => openWebAuthModal({ initialTab: 'register', reason: 'header_cta' })}
                data-testid="dashboard-guest-register-btn"
              >
                {guestMode === 'pending_zalo'
                  ? isVi
                    ? 'Xem mã & QR Zalo'
                    : 'View Zalo Code & QR'
                  : isVi
                    ? 'Miễn phí trải nghiệm sớm'
                    : 'Free Early Access'}
              </Button>
            </Stack>
          </Stack>
        </Paper>
      )}

      {/* Expiring Quotes Alert */}
      <ExpiringQuotesAlert />

      {/* Gentle 14-day Database Backup Reminder (Package 3) */}
      <BackupReminderBanner savedQuotesCount={savedQuotes.length} />

      {/* Task List (Compact Workshop Workbench / Auto-Slim Bar) */}
      <Box sx={{ mb: 3 }}>
        <TaskList readOnly={readOnlyExpired} />
      </Box>

      {/* All Quotes (Priority Sorted) */}
      <Box sx={{ mb: 4 }}>
        <Typography variant="h6" sx={{ mb: 2 }}>
          {t.dashboard.allQuotes} ({activeQuotes.length})
        </Typography>
        <Typography variant="caption" color="text.secondary" sx={{ mb: 2, display: 'block' }}>
          Priority: {t.dashboard.statusAccepted} → {t.dashboard.statusInProduction} → {t.dashboard.statusSent} → {t.dashboard.statusDraft} → {t.dashboard.statusRejected} → {t.dashboard.statusCompleted}
        </Typography>
        <QuoteGrid title={t.dashboard.allQuotes} data={activeQuotes} readOnly={readOnlyExpired} />
      </Box>

      <Divider sx={{ my: 4 }} />

      {/* Customer Analytics */}
      <Box>
        <Typography variant="h6" sx={{ mb: 2 }}>
          {t.dashboard.customerAnalytics}
        </Typography>
        <CustomerAnalytics />
      </Box>

      <NewQuoteDialog open={newQuoteOpen} onClose={() => setNewQuoteOpen(false)} onNext={handleNext} />
    </Box>
  );
}
