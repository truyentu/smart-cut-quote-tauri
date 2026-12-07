import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, CircularProgress, Container, Paper, Stack, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '../../i18n';
import { isWebPlatform } from '../../platform';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import type { LicenseState } from '../../services/licenseService';
import {
  consumeWebTrialAction,
  type TrialLimitReachedInfo,
} from '../../services/webTrialUsageService';
import { TrialLimitReachedContent } from './TrialLimitReachedDialog';
import MobileMiniCadRedirect from './MobileMiniCadRedirect';

interface WebMiniCadGateProps {
  licenseState: LicenseState | null;
  onOpenAccountDialog: () => void;
  children: React.ReactNode;
}

/**
 * Enforces the 5-sessions/day MiniCAD 2D limit ONLY on Web SaaS Trial accounts.
 * - Consumes strictly ONCE per MiniCAD mount/session using a stable idempotency_key.
 * - Staying inside MiniCAD drawing, saving DXF, or switching tabs never deducts again.
 * - Paid `Active` Web accounts & all Desktop `.EXE`/`.MSI` users enter MiniCAD without restriction.
 */
export default function WebMiniCadGate({
  licenseState,
  onOpenAccountDialog,
  children,
}: WebMiniCadGateProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const navigate = useNavigate();
  const webMode = isWebPlatform();
  const { isMobile } = useResponsiveLayout();

  const shouldEnforceBeforeRender = webMode && !isMobile && licenseState?.state === 'Trial';
  const shouldConsumeUsage =
    webMode && !isMobile && (licenseState?.state === 'Trial' || licenseState?.state === 'Active');
  const sessionKeyRef = useRef<string>(`minicad:${crypto.randomUUID()}`);
  const enteredWithoutGateRef = useRef<boolean>(!shouldEnforceBeforeRender);
  const [status, setStatus] = useState<'checking' | 'allowed' | 'limit' | 'error'>(() =>
    shouldEnforceBeforeRender ? 'checking' : 'allowed',
  );
  const [limitInfo, setLimitInfo] = useState<TrialLimitReachedInfo | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  useEffect(() => {
    if (!shouldConsumeUsage) {
      enteredWithoutGateRef.current = true;
      setStatus('allowed');
      return;
    }
    // If the user opened MiniCAD in Guest / PendingZalo mode and later unlocked while still
    // editing on /cad, keep their open drawing uninterrupted without retroactively consuming a turn.
    if (enteredWithoutGateRef.current) {
      setStatus('allowed');
      return;
    }
    let cancelled = false;
    if (retryToken > 0 && shouldEnforceBeforeRender) {
      setStatus('checking');
      setErrorMsg(null);
    }

    const run = async () => {
      try {
        const res = await consumeWebTrialAction('minicad_open', sessionKeyRef.current, {
          emitLimitDialog: false,
        });
        if (cancelled) return;
        if (res.allowed) {
          setStatus('allowed');
        } else {
          setLimitInfo(res.limitInfo);
          setStatus('limit');
        }
      } catch (err) {
        if (cancelled) return;
        if (shouldEnforceBeforeRender) {
          setErrorMsg(err instanceof Error ? err.message : String(err));
          setStatus('error');
        } else {
          setStatus('allowed');
        }
      }
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [shouldConsumeUsage, shouldEnforceBeforeRender, retryToken]);

  if (webMode && isMobile) {
    return <MobileMiniCadRedirect />;
  }

  if (status === 'allowed') {
    return <>{children}</>;
  }

  if (status === 'checking') {
    return (
      <Box
        data-testid="minicad-quota-checking"
        sx={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 2,
          bgcolor: '#F5F7FA',
        }}
      >
        <CircularProgress size={32} />
        <Typography variant="body2" color="text.secondary">
          {isVi ? 'Đang khởi mở phiên MiniCAD 2D...' : 'Opening MiniCAD 2D session...'}
        </Typography>
      </Box>
    );
  }

  return (
    <Box
      data-testid="minicad-trial-limit-screen"
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        bgcolor: '#F5F7FA',
        p: 3,
      }}
    >
      <Container maxWidth="sm">
        <Paper elevation={3} sx={{ p: { xs: 3, sm: 4 }, borderRadius: 2.5 }}>
          <Stack spacing={2.5}>
            <Typography variant="h6" sx={{ fontWeight: 700 }}>
              {status === 'limit'
                ? isVi
                  ? 'Đã hết 5/5 lượt mở MiniCAD hôm nay'
                  : 'Daily MiniCAD Limit Reached (5/5)'
                : isVi
                  ? 'Không thể mở MiniCAD lúc này'
                  : 'Unable to open MiniCAD'}
            </Typography>

            {status === 'limit' && limitInfo ? (
              <TrialLimitReachedContent
                info={limitInfo}
                onOpenAccountDialog={() => {
                  // Pass deterministic router state so Header opens SaasAccountDialog reliably after mount
                  navigate('/', { state: { openSaasAccount: true } });
                  onOpenAccountDialog();
                }}
              />
            ) : (
              <Alert severity="error">{errorMsg}</Alert>
            )}

            <Stack direction="row" spacing={1.25}>
              <Button
                variant="outlined"
                startIcon={<ArrowBackIcon />}
                onClick={() => navigate('/')}
                data-testid="minicad-limit-back-btn"
              >
                {isVi ? 'Quay về Bảng điều khiển' : 'Back to Dashboard'}
              </Button>
              {status === 'error' && (
                <Button
                  variant="contained"
                  onClick={() => setRetryToken((n) => n + 1)}
                  data-testid="minicad-quota-retry-btn"
                >
                  {isVi ? 'Thử lại' : 'Retry'}
                </Button>
              )}
            </Stack>
          </Stack>
        </Paper>
      </Container>
    </Box>
  );
}
