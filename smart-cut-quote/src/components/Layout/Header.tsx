/**
 * Header component - Top AppBar with title and actions
 */

import { useEffect, useState } from 'react';
import { AppBar, Toolbar, Typography, IconButton, Box, Button, Chip, Tooltip } from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import SettingsIcon from '@mui/icons-material/Settings';
import ArchitectureIcon from '@mui/icons-material/Architecture';
import FeedbackOutlinedIcon from '@mui/icons-material/FeedbackOutlined';
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import CloudQueueIcon from '@mui/icons-material/CloudQueue';
import LoginIcon from '@mui/icons-material/Login';
import LockClockIcon from '@mui/icons-material/LockClock';
import PersonOutlineIcon from '@mui/icons-material/PersonOutline';
import MenuIcon from '@mui/icons-material/Menu';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useI18n } from '../../i18n';
import { isWebPlatform } from '../../platform';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import LanguageToggle from './LanguageToggle';
import LicenseStatusBadge from '../License/LicenseStatusBadge';
import FeedbackDialog from '../Feedback/FeedbackDialog';
import CloudSyncBadge from '../SaaS/CloudSyncBadge';
import CloudConflictDialog from '../SaaS/CloudConflictDialog';
import SaasAccountDialog from '../SaaS/SaasAccountDialog';
import DesktopCloudAuthDialog from '../SaaS/DesktopCloudAuthDialog';
import TrialLimitReachedDialog from '../SaaS/TrialLimitReachedDialog';
import { AccountNotificationBell } from '../SaaS/AccountNotifications';
import { useCloudSyncState } from '../SaaS/useCloudSyncState';
import { getCompanyInfo } from '../../services/database';
import type { LicenseState } from '../../services/licenseService';
import {
  getMsUntilNextVietnamMidnight,
  resolveDisplayDailyUsage,
} from '../../services/webTrialUsageService';
import { openWebAuthModal } from '../../services/webGuestMode';

interface HeaderProps {
  licenseState: LicenseState | null;
  onLicenseStateChange?: (state: LicenseState) => void;
  onOpenMobileMenu?: () => void;
}

export function maskLicenseKey(rawKey: string): string {
  const trimmed = String(rawKey || '').trim();
  if (!trimmed) return '[Company Name]';
  const parts = trimmed.split('-');
  if (parts.length >= 3) {
    return [
      parts[0],
      ...parts.slice(1, -1).map(() => '****'),
      parts[parts.length - 1],
    ].join('-');
  }
  if (trimmed.length > 6) {
    return `${trimmed.slice(0, 3)}****${trimmed.slice(-4)}`;
  }
  return '****';
}

function isPlaceholderCompanyName(name: string | null | undefined): boolean {
  const cleaned = String(name || '').trim();
  if (!cleaned) return true;
  const lower = cleaned.toLowerCase();
  return lower === 'your company name' || lower === '[company name]' || lower === 'company name';
}

export default function Header({
  licenseState,
  onLicenseStateChange,
  onOpenMobileMenu,
}: HeaderProps) {
  const { t, language } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const webMode = isWebPlatform();
  const { isMobile, isNarrowMobile, isTablet } = useResponsiveLayout();
  const { syncState, session } = useCloudSyncState();

  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const [desktopCloudAuthOpen, setDesktopCloudAuthOpen] = useState(false);
  const [conflictDismissedForRev, setConflictDismissedForRev] = useState<number | null>(null);
  const [manualConflictOpen, setManualConflictOpen] = useState(false);
  const [companyName, setCompanyName] = useState<string>('');
  const [midnightTick, setMidnightTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const refreshCompany = () => {
      Promise.resolve(getCompanyInfo())
        .then((info) => {
          if (!cancelled && info?.company_name && !isPlaceholderCompanyName(info.company_name)) {
            setCompanyName(info.company_name.trim());
          } else if (!cancelled) {
            setCompanyName('');
          }
        })
        .catch(() => {
          // Ignore when SQLite is not initialized in unit test environments
        });
    };

    refreshCompany();
    const handleHydrated = () => refreshCompany();
    const handleOpenAccount = () => setAccountOpen(true);
    const handleOpenDesktopCloudAuth = () => setDesktopCloudAuthOpen(true);
    const handleOpenFeedback = () => setFeedbackOpen(true);

    if (typeof window !== 'undefined') {
      window.addEventListener('smartcut-cloud-hydrated', handleHydrated);
      window.addEventListener('smartcut-open-saas-account', handleOpenAccount);
      window.addEventListener('smartcut-open-desktop-cloud-auth', handleOpenDesktopCloudAuth);
      window.addEventListener('smartcut-open-feedback', handleOpenFeedback);
    }
    return () => {
      cancelled = true;
      if (typeof window !== 'undefined') {
        window.removeEventListener('smartcut-cloud-hydrated', handleHydrated);
        window.removeEventListener('smartcut-open-saas-account', handleOpenAccount);
        window.removeEventListener('smartcut-open-desktop-cloud-auth', handleOpenDesktopCloudAuth);
        window.removeEventListener('smartcut-open-feedback', handleOpenFeedback);
      }
    };
  }, [location.pathname]);

  // Deterministic trigger when returning from /cad WebMiniCadGate ("Nhập mã bản quyền")
  useEffect(() => {
    const routeState = location.state as { openSaasAccount?: boolean } | null;
    if (routeState?.openSaasAccount) {
      setAccountOpen(true);
      navigate(location.pathname, { replace: true, state: null });
    }
  }, [location.pathname, location.state, navigate]);

  const displayUsage = resolveDisplayDailyUsage(session);

  // Schedule a single rollover re-render right after 00:00:01 VN so idle Web Trial tabs reset to 0/5 automatically
  useEffect(() => {
    if (!webMode || licenseState?.state !== 'Trial' || displayUsage.unlimited) {
      return;
    }
    const delayMs = getMsUntilNextVietnamMidnight(session);
    if (delayMs === null || typeof window === 'undefined') {
      return;
    }
    const timer = window.setTimeout(() => {
      setMidnightTick((n) => n + 1);
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [webMode, licenseState?.state, displayUsage.unlimited, session, midnightTick]);

  const isWebGuest = webMode && licenseState?.state === 'NotActivated';
  const isWebPendingZalo = webMode && licenseState?.state === 'PendingZalo';

  const licensedCompanyName = companyName
    ? companyName
    : session?.me.user.company_name
      ? session.me.user.company_name
      : isWebGuest
        ? language === 'vi'
          ? 'SmartCut — Dùng thử (Guest)'
          : 'SmartCut — Guest Preview'
        : licenseState?.state === 'Active'
          ? maskLicenseKey(licenseState.license_key)
          : 'SmartCut — KamiraIndustries';

  const cloudSyncActive = (webMode && !isWebGuest) || Boolean(session);

  const conflictAutoOpen =
    cloudSyncActive &&
    syncState.status === 'conflict' &&
    syncState.conflict !== null &&
    conflictDismissedForRev !== syncState.conflict.latestRevision;

  const showConflictDialog =
    cloudSyncActive && syncState.conflict !== null && (manualConflictOpen || conflictAutoOpen);

  const mobileTitle = companyName
    ? companyName
    : session?.me.user.company_name
      ? session.me.user.company_name
      : isWebGuest
        ? isNarrowMobile
          ? 'SmartCut'
          : 'SmartCut • Guest'
        : 'SmartCut';

  const mobileSubtitle = isWebGuest
    ? language === 'vi'
      ? 'Chế độ dùng thử (Guest)'
      : 'Guest Preview Mode'
    : isWebPendingZalo && licenseState?.state === 'PendingZalo'
      ? `Chờ duyệt • ${licenseState.zalo_verify_code || 'SC-XXXX'}`
      : syncState.status === 'conflict'
        ? language === 'vi'
          ? '⚠ Xung đột đồng bộ'
          : '⚠ Sync conflict'
        : syncState.status === 'syncing'
          ? language === 'vi'
            ? '☁ Đang đồng bộ...'
            : '☁ Syncing...'
          : syncState.status === 'offline'
            ? language === 'vi'
              ? 'Chờ kết nối mạng'
              : 'Offline'
            : language === 'vi'
              ? '☁ Đã đồng bộ đám mây'
              : '☁ Cloud synced';

  return (
    <>
      <AppBar
        position="static"
        color="default"
        elevation={1}
        sx={{
          zIndex: (theme) => theme.zIndex.drawer + 1,
          flexShrink: 0,
          bgcolor: isMobile ? '#ffffff' : undefined,
        }}
      >
        {isMobile ? (
          <Toolbar
            data-testid="mobile-header-toolbar"
            sx={{
              minHeight: 50,
              height: 50,
              px: 1,
              gap: 0.75,
              justifyContent: 'space-between',
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0, flex: 1 }}>
              <IconButton
                edge="start"
                color="inherit"
                aria-label={language === 'vi' ? 'Mở menu điều hướng' : 'Open menu'}
                data-testid="mobile-menu-btn"
                onClick={onOpenMobileMenu}
                sx={{ width: 40, height: 40, flexShrink: 0 }}
              >
                <MenuIcon />
              </IconButton>
              <Box sx={{ minWidth: 0, flex: 1 }}>
                <Typography
                  variant="subtitle2"
                  noWrap
                  sx={{ fontWeight: 700, lineHeight: 1.2, color: '#0F172A', fontSize: '0.88rem' }}
                >
                  {mobileTitle}
                </Typography>
                <Typography
                  variant="caption"
                  noWrap
                  data-testid={isWebGuest ? 'web-guest-badge' : undefined}
                  onClick={
                    isWebGuest
                      ? () => openWebAuthModal({ initialTab: 'register', reason: 'header_cta' })
                      : syncState.status === 'conflict'
                        ? () => setManualConflictOpen(true)
                        : undefined
                  }
                  sx={{
                    display: 'block',
                    lineHeight: 1.15,
                    fontSize: '0.68rem',
                    fontWeight: 600,
                    color: isWebGuest || isWebPendingZalo
                      ? '#B45309'
                      : syncState.status === 'conflict'
                        ? 'error.main'
                        : '#047857',
                  }}
                >
                  {mobileSubtitle}
                </Typography>
              </Box>
            </Box>

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
              {isWebGuest && (
                <Button
                  size="small"
                  variant="contained"
                  color="primary"
                  onClick={() => openWebAuthModal({ initialTab: 'register', reason: 'header_cta' })}
                  data-testid="web-guest-auth-btn"
                  sx={{
                    minHeight: 36,
                    px: isNarrowMobile ? 1 : 1.35,
                    fontSize: '0.74rem',
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    minWidth: 'auto',
                    borderRadius: 2,
                    textTransform: 'none',
                  }}
                >
                  {language === 'vi'
                    ? isNarrowMobile
                      ? 'Mở Full'
                      : 'Đăng ký miễn phí'
                    : isNarrowMobile
                      ? 'Free Access'
                      : 'Free Early Access'}
                </Button>
              )}

              {isWebPendingZalo && licenseState?.state === 'PendingZalo' && (
                <Chip
                  size="small"
                  color="warning"
                  icon={<LockClockIcon fontSize="small" />}
                  label={licenseState.zalo_verify_code || 'SC-XXXX'}
                  data-testid="web-pending-zalo-header-badge"
                  onClick={() => openWebAuthModal({ reason: 'pending_zalo_badge' })}
                  sx={{ fontWeight: 700, cursor: 'pointer', height: 32 }}
                />
              )}

              {!isWebGuest && !isWebPendingZalo && webMode && licenseState?.state === 'Trial' && !displayUsage.unlimited && (
                <Chip
                  size="small"
                  color="warning"
                  variant="outlined"
                  data-testid="web-trial-usage-badge"
                  onClick={() => setAccountOpen(true)}
                  label={`${displayUsage.quotesUsed}/${displayUsage.quotesLimit} BG`}
                  sx={{ fontWeight: 700, cursor: 'pointer', height: 32, bgcolor: '#FFF8EB' }}
                />
              )}

              {session && !isWebGuest && !isWebPendingZalo && (
                <>
                  <AccountNotificationBell onOpenAccount={() => setAccountOpen(true)} />
                  <IconButton
                    color="inherit"
                    aria-label={language === 'vi' ? 'Tài khoản' : 'Account'}
                    data-testid="saas-open-account-btn"
                    onClick={() => setAccountOpen(true)}
                    sx={{ width: 38, height: 38 }}
                  >
                    <AccountCircleOutlinedIcon />
                  </IconButton>
                </>
              )}
            </Box>
          </Toolbar>
        ) : (
        <Toolbar
          sx={{
            minHeight: { xs: 50, xl: 60 },
            height: { xs: 50, xl: 60 },
            px: isTablet ? 1.25 : { xs: 1.5, xl: 3 },
          }}
        >
          {/* Licensed to company name - Center */}
          <Typography
            variant="h6"
            component="div"
            noWrap
            sx={{
              flexGrow: 1,
              minWidth: 0,
              mr: 1,
              fontSize: { xs: '0.88rem', lg: '0.95rem', xl: '1.15rem' },
            }}
          >
            <Box
              component="span"
              sx={{
                fontWeight: 400,
                color: 'text.secondary',
                display: { xs: 'none', lg: 'inline' },
              }}
            >
              {t.header.licensedTo}{' '}
            </Box>
            <Box component="span" sx={{ fontWeight: 600 }}>
              {licensedCompanyName}
            </Box>
          </Typography>

          <Box sx={{ display: 'flex', gap: { xs: 0.5, md: 0.75 }, alignItems: 'center', flexShrink: 0 }}>
            {import.meta.env.DEV && !isTablet && (
              <Button
                component={Link}
                to="/cad"
                size="small"
                variant="outlined"
                startIcon={<ArchitectureIcon fontSize="small" />}
                sx={{ display: { xs: 'none', md: 'inline-flex' }, py: 0.25 }}
              >
                Mini CAD
              </Button>
            )}
            {cloudSyncActive && !isWebPendingZalo && (
              <CloudSyncBadge
                syncState={syncState}
                pendingZalo={session?.me.license.status === 'PendingZalo'}
                onConflictClick={() => setManualConflictOpen(true)}
                onAccountClick={() => setAccountOpen(true)}
              />
            )}
            {isWebGuest && (
              <>
                <Chip
                  size="small"
                  color="warning"
                  variant="outlined"
                  icon={<PersonOutlineIcon fontSize="small" />}
                  label={
                    language === 'vi'
                      ? isTablet
                        ? 'Guest'
                        : 'Chế độ dùng thử (Guest)'
                      : isTablet
                        ? 'Guest'
                        : 'Guest Preview Mode'
                  }
                  data-testid="web-guest-badge"
                  onClick={() => openWebAuthModal({ initialTab: 'register', reason: 'header_cta' })}
                  sx={{
                    display: { xs: 'none', sm: 'inline-flex' },
                    fontWeight: 600,
                    cursor: 'pointer',
                    bgcolor: '#FFF8EB',
                  }}
                />
                <Button
                  size="small"
                  variant="contained"
                  color="primary"
                  startIcon={<LoginIcon fontSize="small" />}
                  onClick={() => openWebAuthModal({ initialTab: 'register', reason: 'header_cta' })}
                  data-testid="web-guest-auth-btn"
                  sx={{
                    py: 0.35,
                    px: { xs: 1, md: 1.25 },
                    fontSize: { xs: '0.72rem', md: '0.8rem' },
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    minWidth: 'auto',
                  }}
                >
                  {language === 'vi'
                    ? isTablet
                      ? 'Mở khóa Full (Zalo)'
                      : 'Miễn phí trải nghiệm sớm — Đăng ký Zalo'
                    : isTablet
                      ? 'Free Early Access'
                      : 'Free Early Access — Sign Up via Zalo'}
                </Button>
              </>
            )}
            {isWebPendingZalo && licenseState?.state === 'PendingZalo' && (
              <Tooltip
                title={
                  language === 'vi'
                    ? 'Bấm để mở lại hộp thoại mã & QR xác thực Zalo 0377.472.967'
                    : 'Click to reopen Zalo 0377.472.967 verification code & QR dialog'
                }
              >
                <Chip
                  size="small"
                  color="warning"
                  icon={<LockClockIcon fontSize="small" />}
                  label={
                    language === 'vi'
                      ? `Chờ duyệt Zalo • ${licenseState.zalo_verify_code || 'SC-XXXX'}`
                      : `Pending Zalo • ${licenseState.zalo_verify_code || 'SC-XXXX'}`
                  }
                  data-testid="web-pending-zalo-header-badge"
                  onClick={() => openWebAuthModal({ reason: 'pending_zalo_badge' })}
                  sx={{ fontWeight: 700, cursor: 'pointer' }}
                />
              </Tooltip>
            )}
            {!webMode && !session && (
              <Tooltip
                title={
                  language === 'vi'
                    ? 'Tùy chọn đăng nhập để đồng bộ báo giá hai chiều với SmartCut Web SaaS (không bắt buộc)'
                    : 'Optionally sign in to sync quotes two-way with SmartCut Web SaaS'
                }
              >
                <Button
                  size="small"
                  variant="outlined"
                  color="inherit"
                  startIcon={<CloudQueueIcon fontSize="small" />}
                  onClick={() => setDesktopCloudAuthOpen(true)}
                  data-testid="desktop-open-cloud-sync-btn"
                  sx={{ py: 0.25, px: 1, minWidth: 'auto', whiteSpace: 'nowrap' }}
                >
                  {language === 'vi' ? 'Đồng bộ Đám mây' : 'Cloud Sync'}
                </Button>
              </Tooltip>
            )}
            <Tooltip
              title={
                language === 'vi'
                  ? 'Góp ý, yêu cầu tính năng hoặc báo lỗi'
                  : 'Send feedback, feature request, or bug report'
              }
            >
              <Button
                size="small"
                variant="outlined"
                color="primary"
                startIcon={<FeedbackOutlinedIcon fontSize="small" />}
                onClick={() => setFeedbackOpen(true)}
                data-testid="header-feedback-btn"
                sx={{ py: 0.25, px: 1, minWidth: 'auto', whiteSpace: 'nowrap' }}
              >
                {language === 'vi' ? 'Góp ý' : 'Feedback'}
              </Button>
            </Tooltip>
            {isWebGuest || isWebPendingZalo ? null : webMode &&
            licenseState?.state === 'Trial' &&
            !displayUsage.unlimited ? (
              <Tooltip
                title={
                  language === 'vi'
                    ? 'Hạn mức sử dụng trong ngày (tự động làm mới 00:00 giờ VN). Bấm để xem chi tiết tài khoản.'
                    : 'Daily usage allowance (resets 00:00 VN time). Click for account details.'
                }
              >
                <Chip
                  size="small"
                  color="warning"
                  data-testid="web-trial-usage-badge"
                  onClick={() => setAccountOpen(true)}
                  label={
                    isTablet
                      ? `${displayUsage.quotesUsed}/${displayUsage.quotesLimit} BG • ${licenseState.days_left}N`
                      : language === 'vi'
                        ? `Dùng thử còn ${licenseState.days_left} ngày • Báo giá ${displayUsage.quotesUsed}/${displayUsage.quotesLimit} • MiniCAD ${displayUsage.minicadUsed}/${displayUsage.minicadLimit}`
                        : `Trial ${licenseState.days_left}d • Quotes ${displayUsage.quotesUsed}/${displayUsage.quotesLimit} • MiniCAD ${displayUsage.minicadUsed}/${displayUsage.minicadLimit}`
                  }
                  sx={{ fontWeight: 600, cursor: 'pointer' }}
                />
              </Tooltip>
            ) : (
              <LicenseStatusBadge state={licenseState} />
            )}
            {session && (
              <>
                <AccountNotificationBell onOpenAccount={() => setAccountOpen(true)} />
                <Button
                  size="small"
                  variant="outlined"
                  color="inherit"
                  startIcon={<AccountCircleOutlinedIcon fontSize="small" />}
                  onClick={() => setAccountOpen(true)}
                  data-testid="saas-open-account-btn"
                  sx={{ py: 0.25, px: 1, minWidth: 'auto', whiteSpace: 'nowrap' }}
                >
                  {language === 'vi' ? 'Tài khoản' : 'Account'}
                </Button>
              </>
            )}
            {!isTablet && (
              <IconButton
                color="inherit"
                size="small"
                title={t.header.saveQuote}
                onClick={() => navigate('/summary')}
              >
                <SaveIcon fontSize="small" />
              </IconButton>
            )}
            <LanguageToggle />
            {!isTablet && (
              <IconButton
                color="inherit"
                size="small"
                title={t.header.settings}
                onClick={() => navigate('/settings')}
              >
                <SettingsIcon fontSize="small" />
              </IconButton>
            )}
          </Box>
        </Toolbar>
        )}
      </AppBar>
      <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      {cloudSyncActive && (
        <>
          <CloudConflictDialog
            open={showConflictDialog}
            conflict={syncState.conflict}
            onClose={() => {
              setManualConflictOpen(false);
              if (syncState.conflict) {
                setConflictDismissedForRev(syncState.conflict.latestRevision);
              }
            }}
          />
          <SaasAccountDialog
            open={accountOpen}
            onClose={() => setAccountOpen(false)}
            syncState={syncState}
            session={session}
            onLicenseStateUpdated={(next) => {
              onLicenseStateChange?.(next);
            }}
          />
        </>
      )}
      {webMode && (
        <TrialLimitReachedDialog onOpenAccountDialog={() => setAccountOpen(true)} />
      )}
      {!webMode && (
        <DesktopCloudAuthDialog
          open={desktopCloudAuthOpen}
          onClose={() => setDesktopCloudAuthOpen(false)}
        />
      )}
    </>
  );
}
