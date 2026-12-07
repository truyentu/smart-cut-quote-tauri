/**
 * Main App component
 * Sets up routing and application layout
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Snackbar from '@mui/material/Snackbar';
import Typography from '@mui/material/Typography';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { viVN, enUS } from '@mui/material/locale';
import { viVN as dgViVN, enUS as dgEnUS } from '@mui/x-data-grid/locales';
import CssBaseline from '@mui/material/CssBaseline';
import AppLayout from './components/Layout/AppLayout';
import { useI18n } from './i18n';
import ActivationDialog from './components/License/ActivationDialog';
import TrialBanner from './components/License/TrialBanner';
import SaasAuthGate from './components/SaaS/SaasAuthGate';
import SaasPendingZaloScreen from './components/SaaS/SaasPendingZaloScreen';
import WebMiniCadGate from './components/SaaS/WebMiniCadGate';
import WebExpiredReadOnlyBanner, {
  WebReadOnlyLockedFeature,
  isWebReadOnlyLicenseState,
} from './components/SaaS/WebExpiredReadOnlyBanner';
import AppErrorBoundary from './components/Feedback/AppErrorBoundary';
import { getMobileSafeSnackbarProps, useResponsiveLayout } from './hooks/useResponsiveLayout';
import { getWebCloudSyncManager, isWebPlatform } from './platform';
import { installGlobalCrashListeners } from './services/feedbackService';
import {
  getLicenseConfig,
  getLicenseState,
  isLicenseBlocking,
  recheckLicense,
  type LicenseState,
} from './services/licenseService';
import {
  resetWebGuestModeForTests,
  setWebAuthModalOpen,
  setWebGuestLicenseState,
  subscribeWebAuthModal,
  type WebGuestPromptReason,
} from './services/webGuestMode';

// Import pages
import Dashboard from './pages/Dashboard';
import ClientSelection from './pages/ClientSelection';
import FileUpload from './pages/FileUpload';
import PartLibrary from './pages/PartLibrary';
import Nesting from './pages/Nesting';
import Summary from './pages/Summary';
import Settings from './pages/Settings';
import Reports from './pages/Reports';
import MiniCad from './pages/MiniCad';

const PENDING_ZALO_POLL_MS = 10_000;

function App() {
  const { language, t } = useI18n();
  const isVi = language === 'vi';
  const webMode = isWebPlatform();
  const { isMobile } = useResponsiveLayout();

  const [licenseState, setLicenseState] = useState<LicenseState | null>(null);
  const [activationOpen, setActivationOpen] = useState(false);

  // Web SaaS in-app Auth & 2-column Pending Zalo modal state (never navigates away or drops drafts)
  const [webAuthModal, setWebAuthModal] = useState<{
    open: boolean;
    initialTab: 'register' | 'login';
    reason?: WebGuestPromptReason;
    notice?: string | null;
  }>({ open: false, initialTab: 'register' });
  const [pendingZaloModalOpen, setPendingZaloModalOpen] = useState(false);
  const [detachedWorkspaceBlocked, setDetachedWorkspaceBlocked] = useState(false);
  const [unlockToast, setUnlockToast] = useState<string | null>(null);

  const licenseStateRef = useRef<LicenseState | null>(null);
  const pendingPollInFlightRef = useRef(false);
  const isViRef = useRef(isVi);
  isViRef.current = isVi;

  const applyLicenseState = useCallback((next: LicenseState | null) => {
    const prev = licenseStateRef.current;
    licenseStateRef.current = next;
    setWebGuestLicenseState(next);
    setLicenseState(next);

    if (webMode) {
      const syncMgr = getWebCloudSyncManager();
      const detached =
        next?.state === 'NotActivated' &&
        Boolean(syncMgr?.hasDetachedAuthenticatedWorkspace?.());
      setDetachedWorkspaceBlocked(detached);
      if (detached) {
        setWebAuthModal({
          open: true,
          initialTab: 'login',
          reason: 'session_expired',
          notice: null,
        });
      }

      if (next?.state === 'PendingZalo' && prev?.state !== 'PendingZalo') {
        setPendingZaloModalOpen(true);
      } else if (next?.state !== 'PendingZalo') {
        setPendingZaloModalOpen(false);
      }

      if (
        prev?.state === 'PendingZalo' &&
        (next?.state === 'Trial' || next?.state === 'Active')
      ) {
        setUnlockToast(
          isViRef.current
            ? 'Đã kích hoạt Miễn phí trải nghiệm sớm — Đầy đủ tính năng! Toàn bộ báo giá & xuất file đã được mở khóa.'
            : 'Free Early Access — Full Features activated! Pricing & file exports are now unlocked.',
        );
      }
    }
  }, [webMode]);

  const handleCloseWebAuthModal = useCallback(async () => {
    const syncMgr = getWebCloudSyncManager();
    if (syncMgr?.hasDetachedAuthenticatedWorkspace?.()) {
      await syncMgr.logoutAndClearLocal();
    }
    setDetachedWorkspaceBlocked(false);
    setWebAuthModal((prev) => ({ ...prev, open: false }));
  }, []);

  // Reset global web guest mode state when <App /> unmounts (keeps tests isolated)
  useEffect(() => {
    return () => {
      resetWebGuestModeForTests();
    };
  }, []);

  // Install silent global JS crash listeners & flush pending Rust/offline crashes
  useEffect(() => installGlobalCrashListeners(), []);

  useEffect(() => {
    const MAX_FRONTEND_LICENSE_POLL_SECONDS = 3600;
    let cancelled = false;
    let intervalId: number | undefined;
    let lastVisibilitySyncMs = Date.now();

    const loadLicense = async () => {
      try {
        const state = await getLicenseState();
        if (state && typeof state === 'object' && 'state' in state) {
          if (!cancelled) applyLicenseState(state);
          return;
        }
      } catch {
        // Fall through to explicit recheck if initial state IPC fails
      }
      try {
        const state = await recheckLicense();
        if (!cancelled) {
          applyLicenseState(
            state && typeof state === 'object' && 'state' in state
              ? state
              : { state: 'NotActivated' },
          );
        }
      } catch {
        if (!cancelled) applyLicenseState({ state: 'NotActivated' });
      }
    };

    const refreshLicenseState = async () => {
      try {
        const current = await getLicenseState();
        if (current && typeof current === 'object' && 'state' in current) {
          if (
            current.state === 'Active' &&
            current.next_verify_due_at > 0 &&
            Math.floor(Date.now() / 1000) >= current.next_verify_due_at
          ) {
            const verified = await recheckLicense();
            if (!cancelled) applyLicenseState(verified);
            return;
          }
          if (!cancelled) applyLicenseState(current);
          return;
        }
      } catch {
        // Fall through to online recheck if local state query fails
      }
      try {
        const state = await recheckLicense();
        if (!cancelled) applyLicenseState(state);
      } catch (err) {
        if (!cancelled) {
          applyLicenseState({
            state: 'Blocked',
            reason: err instanceof Error ? err.message : String(err),
          });
        }
      }
    };

    const startPeriodicCheck = async () => {
      let pollSeconds = MAX_FRONTEND_LICENSE_POLL_SECONDS;
      try {
        const config = await getLicenseConfig();
        if (
          config &&
          typeof config.check_interval_seconds === 'number' &&
          Number.isFinite(config.check_interval_seconds) &&
          config.check_interval_seconds > 0
        ) {
          pollSeconds = Math.min(
            Math.max(config.check_interval_seconds, 1),
            MAX_FRONTEND_LICENSE_POLL_SECONDS,
          );
        }
      } catch {
        // Fall back to hourly local expiry polling even if config read fails
      }
      if (!cancelled) {
        intervalId = window.setInterval(() => {
          void refreshLicenseState();
        }, pollSeconds * 1000);
      }
    };

    const handleVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        const now = Date.now();
        if (now - lastVisibilitySyncMs >= 30_000) {
          lastVisibilitySyncMs = now;
          void refreshLicenseState();
        }
      }
    };

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }
    void loadLicense();
    void startPeriodicCheck();
    return () => {
      cancelled = true;
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
      if (intervalId !== undefined) {
        window.clearInterval(intervalId);
      }
    };
  }, [applyLicenseState]);

  // Shared 10-second silent poll while awaiting Zalo approval (works BOTH when modal is open AND
  // when dismissed to preview mode so prices & exports auto-unlock the instant Admin approves).
  useEffect(() => {
    if (!webMode || licenseState?.state !== 'PendingZalo') {
      return;
    }
    let cancelled = false;
    const pollOnce = async () => {
      if (pendingPollInFlightRef.current) return;
      pendingPollInFlightRef.current = true;
      try {
        const next = await recheckLicense();
        if (cancelled) return;
        if (next.state !== 'PendingZalo') {
          applyLicenseState(next);
        }
      } catch {
        // Silently retry on next 10s tick
      } finally {
        pendingPollInFlightRef.current = false;
      }
    };

    const id = window.setInterval(() => {
      void pollOnce();
    }, PENDING_ZALO_POLL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [webMode, licenseState?.state, applyLicenseState, isVi]);

  // Listen for any Guest / PendingZalo unlock request from Header, PartLibrary, Nesting, Summary, or MiniCAD
  useEffect(() => {
    if (!webMode) return;
    return subscribeWebAuthModal((req) => {
      const current = licenseStateRef.current;
      if (current?.state === 'PendingZalo') {
        setPendingZaloModalOpen(true);
        return;
      }
      if (!current || current.state === 'NotActivated') {
        setWebAuthModal({
          open: true,
          initialTab: req.initialTab ?? 'register',
          reason: req.reason,
          notice: req.notice ?? null,
        });
        return;
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('smartcut-open-saas-account'));
      }
    });
  }, [webMode]);

  const anyWebAuthDialogOpen =
    webMode &&
    (webAuthModal.open ||
      detachedWorkspaceBlocked ||
      (licenseState?.state === 'PendingZalo' && pendingZaloModalOpen));

  useEffect(() => {
    setWebAuthModalOpen(anyWebAuthDialogOpen);
    return () => {
      setWebAuthModalOpen(false);
    };
  }, [anyWebAuthDialogOpen]);

  const theme = useMemo(
    () =>
      createTheme(
        {
          palette: {
            primary: {
              main: '#1976d2',
            },
            secondary: {
              main: '#dc004e',
            },
          },
          typography: {
            fontFamily: [
              '-apple-system',
              'BlinkMacSystemFont',
              '"Segoe UI"',
              'Roboto',
              '"Helvetica Neue"',
              'Arial',
              'sans-serif',
            ].join(','),
          },
          ...(webMode
            ? {
                components: {
                  MuiCssBaseline: {
                    styleOverrides: `
                      @media (max-width: 767.95px) {
                        html, body {
                          overscroll-behavior-y: none;
                          -webkit-text-size-adjust: 100%;
                          overflow-x: hidden;
                        }
                        input:not([type="checkbox"]):not([type="radio"]):not([type="range"]),
                        textarea,
                        select,
                        .MuiInputBase-input,
                        .MuiSelect-select {
                          font-size: 16px !important;
                        }
                      }
                    `,
                  },
                },
              }
            : {}),
        },
        language === 'vi' ? viVN : enUS,
        language === 'vi' ? dgViVN : dgEnUS,
      ),
    [language, webMode],
  );

  // Web SaaS enters Guest mode directly on NotActivated & allows draft preview on PendingZalo.
  // If a detached authenticated workspace is pending re-auth after 401, block routes behind the Auth Modal
  // so no prior tenant data can ever be browsed in Guest mode without wiping first.
  // Desktop Windows (.EXE / .MSI) retains 100% of its existing Offline-First / MachineGuid policy.
  const blocking = webMode
    ? licenseState === null || detachedWorkspaceBlocked
    : isLicenseBlocking(licenseState);
  const webReadOnly = webMode && isWebReadOnlyLicenseState(licenseState);

  useEffect(() => {
    if (!webMode || typeof window === 'undefined') return;
    const handleInvalidated = () => {
      applyLicenseState({ state: 'NotActivated' });
      setWebAuthModal({
        open: true,
        initialTab: 'login',
        reason: 'session_expired',
        notice: null,
      });
    };
    const handleSessionCleared = () => {
      setDetachedWorkspaceBlocked(false);
      setWebAuthModal((prev) => ({ ...prev, open: false }));
      applyLicenseState({ state: 'NotActivated' });
    };
    const handleSessionChanged = () => {
      void getLicenseState()
        .then((next) => {
          applyLicenseState(next);
        })
        .catch(() => {
          // Ignore cross-tab refresh errors
        });
    };
    window.addEventListener('smartcut-saas-auth-invalidated', handleInvalidated);
    window.addEventListener('smartcut-saas-session-cleared', handleSessionCleared);
    window.addEventListener('smartcut-saas-session-changed', handleSessionChanged);
    return () => {
      window.removeEventListener('smartcut-saas-auth-invalidated', handleInvalidated);
      window.removeEventListener('smartcut-saas-session-cleared', handleSessionCleared);
      window.removeEventListener('smartcut-saas-session-changed', handleSessionChanged);
    };
  }, [webMode, applyLicenseState]);

  const openSaasAccountDialog = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('smartcut-open-saas-account'));
    }
  };

  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      <AppErrorBoundary>
      <BrowserRouter>
        {licenseState === null ? (
          <Box
            sx={{
              minHeight: '100vh',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 2,
            }}
          >
            <CircularProgress size={32} />
            <Typography variant="body2" color="text.secondary">
              {t.license.statusChecking}
            </Typography>
          </Box>
        ) : blocking ? (
          <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }} />
        ) : (
          <Routes>
            {!webReadOnly && (
              <Route
                path="/cad"
                element={
                  webMode ? (
                    <WebMiniCadGate
                      licenseState={licenseState}
                      onOpenAccountDialog={openSaasAccountDialog}
                    >
                      <MiniCad />
                    </WebMiniCadGate>
                  ) : (
                    <MiniCad />
                  )
                }
              />
            )}
            <Route path="*" element={
          <AppLayout licenseState={licenseState} onLicenseStateChange={applyLicenseState}>
            <TrialBanner
              state={licenseState}
              onActivateClick={() =>
                webMode ? openSaasAccountDialog() : setActivationOpen(true)
              }
            />
            {webMode && licenseState.state === 'PendingZalo' && !pendingZaloModalOpen && (
              <Alert
                severity="warning"
                data-testid="web-pending-zalo-banner"
                sx={{ mb: 1.25 }}
                action={
                  <Button
                    color="inherit"
                    size="small"
                    variant="outlined"
                    onClick={() => setPendingZaloModalOpen(true)}
                    data-testid="web-pending-zalo-reopen-btn"
                  >
                    {isVi ? 'Xem mã & QR Zalo' : 'Open Zalo Code & QR'}
                  </Button>
                }
              >
                {isVi ? (
                  <>
                    <strong>Chờ duyệt Zalo • {licenseState.zalo_verify_code || 'SC-XXXX'}</strong> — Đang ở chế độ xem trước bản nháp (ẩn giá &amp; khóa xuất file). Giá sẽ tự động mở khóa ngay khi Admin duyệt Zalo 0377.472.967!
                  </>
                ) : (
                  <>
                    <strong>Pending Zalo • {licenseState.zalo_verify_code || 'SC-XXXX'}</strong> — Preview mode (pricing hidden &amp; exports locked). Automatically unlocks once Zalo 0377.472.967 is approved.
                  </>
                )}
              </Alert>
            )}
            {webMode && (
              <WebExpiredReadOnlyBanner
                state={licenseState}
                onOpenAccountDialog={openSaasAccountDialog}
              />
            )}
            <Box sx={{ flex: 1, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
              <Routes>
                <Route
                  path="/"
                  element={
                    <Dashboard
                      readOnlyExpired={webReadOnly}
                      onOpenAccountDialog={openSaasAccountDialog}
                    />
                  }
                />
                <Route
                  path="/cad"
                  element={<WebReadOnlyLockedFeature onOpenAccountDialog={openSaasAccountDialog} />}
                />
                <Route
                  path="/client"
                  element={
                    webReadOnly ? (
                      <WebReadOnlyLockedFeature onOpenAccountDialog={openSaasAccountDialog} />
                    ) : (
                      <ClientSelection />
                    )
                  }
                />
                <Route
                  path="/upload"
                  element={
                    webReadOnly ? (
                      <WebReadOnlyLockedFeature onOpenAccountDialog={openSaasAccountDialog} />
                    ) : (
                      <FileUpload />
                    )
                  }
                />
                <Route
                  path="/library"
                  element={
                    webReadOnly ? (
                      <WebReadOnlyLockedFeature onOpenAccountDialog={openSaasAccountDialog} />
                    ) : (
                      <PartLibrary />
                    )
                  }
                />
                <Route
                  path="/nesting"
                  element={
                    webReadOnly ? (
                      <WebReadOnlyLockedFeature onOpenAccountDialog={openSaasAccountDialog} />
                    ) : (
                      <Nesting />
                    )
                  }
                />
                <Route path="/summary" element={<Summary />} />
                <Route path="/settings" element={<Settings />} />
                <Route path="/reports" element={<Reports />} />
              </Routes>
            </Box>
          </AppLayout>
            } />
          </Routes>
        )}

        {/* Web SaaS In-App Auth Modal (works on ALL routes including /cad MiniCAD without losing drafts) */}
        {webMode && licenseState?.state === 'NotActivated' && (
          <SaasAuthGate
            asDialog
            open={webAuthModal.open || detachedWorkspaceBlocked}
            initialTab={webAuthModal.initialTab}
            promptReason={detachedWorkspaceBlocked ? 'session_expired' : webAuthModal.reason}
            externalNotice={webAuthModal.notice}
            requiresLocalWipeOnClose={detachedWorkspaceBlocked}
            onClose={handleCloseWebAuthModal}
            onAuthenticated={(nextState) => {
              setDetachedWorkspaceBlocked(false);
              setWebAuthModal((prev) => ({ ...prev, open: false, notice: null }));
              applyLicenseState(nextState);
              if (nextState.state === 'Trial' || nextState.state === 'Active') {
                setUnlockToast(
                  isVi
                    ? 'Đăng nhập thành công! Toàn bộ báo giá & tính năng xuất file đã mở khóa.'
                    : 'Signed in! Pricing & file exports are now unlocked.',
                );
              }
            }}
          />
        )}

        {/* Web SaaS 2-Column PC-Optimized Pending Zalo Verification Modal */}
        {webMode && licenseState?.state === 'PendingZalo' && (
          <SaasPendingZaloScreen
            asDialog
            open={pendingZaloModalOpen}
            disableInternalPoll
            zaloVerifyCode={licenseState.zalo_verify_code}
            zaloContactPhone={licenseState.zalo_contact_phone}
            phoneDisplay={licenseState.phone_display}
            companyName={licenseState.company_name}
            onCloseToPreview={() => setPendingZaloModalOpen(false)}
            onVerified={(nextState) => {
              applyLicenseState(nextState);
            }}
            onLoggedOut={() => {
              setPendingZaloModalOpen(false);
              applyLicenseState({ state: 'NotActivated' });
            }}
          />
        )}

        {webMode && (
          <Snackbar
            open={Boolean(unlockToast)}
            autoHideDuration={6000}
            onClose={() => setUnlockToast(null)}
            data-testid="web-guest-unlocked-snackbar"
            {...getMobileSafeSnackbarProps(
              isMobile,
              { vertical: 'bottom', horizontal: 'center' },
              { zIndex: 1700 },
            )}
          >
            <Alert
              severity="success"
              variant="filled"
              onClose={() => setUnlockToast(null)}
              data-testid="web-guest-unlocked-toast"
            >
              {unlockToast}
            </Alert>
          </Snackbar>
        )}

        {!webMode && licenseState !== null && (
          <ActivationDialog
            open={activationOpen || blocking}
            blocking={blocking}
            onClose={() => setActivationOpen(false)}
            canRecheck={licenseState.state === 'Blocked'}
            blockingReason={
              licenseState.state === 'Blocked' || licenseState.state === 'Expired'
                ? licenseState.reason
                : undefined
            }
            onActivated={(state) => {
              applyLicenseState(state);
              if (!isLicenseBlocking(state)) {
                setActivationOpen(false);
              }
            }}
          />
        )}
      </BrowserRouter>
      </AppErrorBoundary>
    </ThemeProvider>
  );
}

export default App;
