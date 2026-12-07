import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Container,
  Dialog,
  DialogContent,
  Divider,
  IconButton,
  Paper,
  Stack,
  Typography,
} from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import LogoutIcon from '@mui/icons-material/Logout';
import VerifiedUserOutlinedIcon from '@mui/icons-material/VerifiedUserOutlined';
import ComputerIcon from '@mui/icons-material/Computer';
import PhoneIphoneIcon from '@mui/icons-material/PhoneIphone';
import CloseIcon from '@mui/icons-material/Close';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import LanguageToggle from '../Layout/LanguageToggle';
import { useI18n } from '../../i18n';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import { deactivateLicense, recheckLicense, type LicenseState } from '../../services/licenseService';
import { ZaloQrSvg } from './ZaloQrSvg';

export interface SaasPendingZaloScreenProps {
  zaloVerifyCode: string;
  zaloContactPhone: string;
  phoneDisplay: string;
  companyName: string;
  onVerified: (nextState: LicenseState) => void;
  onLoggedOut: () => void;
  asDialog?: boolean;
  open?: boolean;
  onCloseToPreview?: () => void;
  /** Set true when App.tsx already runs the shared background 10s poll */
  disableInternalPoll?: boolean;
}

const POLL_INTERVAL_MS = 10_000;

export default function SaasPendingZaloScreen({
  zaloVerifyCode,
  zaloContactPhone,
  phoneDisplay,
  companyName,
  onVerified,
  onLoggedOut,
  asDialog = false,
  open = true,
  onCloseToPreview,
  disableInternalPoll = false,
}: SaasPendingZaloScreenProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const { isMobile } = useResponsiveLayout();

  const [checking, setChecking] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const inFlightCheckRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const contactDigits = (zaloContactPhone || '0377472967').replace(/\D+/g, '') || '0377472967';
  const contactFormatted =
    contactDigits.length === 10
      ? `${contactDigits.slice(0, 4)}.${contactDigits.slice(4, 7)}.${contactDigits.slice(7)}`
      : contactDigits;
  const zaloUrl = `https://zalo.me/${contactDigits}`;
  const displayCode = zaloVerifyCode || 'SC-XXXX';

  const templateMessage = `Kich hoat SmartCut Trai nghiem som - Ma: ${displayCode} - SDT: ${phoneDisplay || ''} - Xuong: ${companyName || ''}`.trim();

  const checkActivationStatus = useCallback(
    async (silent: boolean) => {
      if (inFlightCheckRef.current) return;
      inFlightCheckRef.current = true;
      if (!silent) {
        setChecking(true);
        setStatusMessage(null);
      }
      try {
        const next = await recheckLicense();
        if (!mountedRef.current) return;
        if (next.state === 'NotActivated') {
          onLoggedOut();
          return;
        }
        if (next.state !== 'PendingZalo') {
          onVerified(next);
          return;
        }
        if (!silent) {
          setStatusMessage(
            isVi
              ? 'Tài khoản vẫn đang chờ Admin đối chiếu tin nhắn Zalo. Vui lòng nhắn mã xác thực qua Zalo 0377.472.967 rồi bấm kiểm tra lại sau giây lát!'
              : 'Your account is still awaiting Zalo verification. Please send the code via Zalo 0377.472.967 and check again shortly.',
          );
        }
      } catch {
        if (!silent && mountedRef.current) {
          setStatusMessage(
            isVi
              ? 'Không thể kiểm tra trạng thái kích hoạt lúc này. Vui lòng thử lại.'
              : 'Unable to check activation status right now. Please try again.',
          );
        }
      } finally {
        inFlightCheckRef.current = false;
        if (!silent && mountedRef.current) {
          setChecking(false);
        }
      }
    },
    [isVi, onLoggedOut, onVerified],
  );

  const checkFnRef = useRef(checkActivationStatus);
  checkFnRef.current = checkActivationStatus;

  // Silent background poll every 10 seconds to unlock automatically right after Admin approves
  useEffect(() => {
    if (disableInternalPoll || (asDialog && !open)) {
      return;
    }
    const id = window.setInterval(() => {
      void checkFnRef.current(true);
    }, POLL_INTERVAL_MS);
    return () => {
      window.clearInterval(id);
    };
  }, [disableInternalPoll, asDialog, open]);

  const handleCopyAndOpenZalo = () => {
    // Open Zalo synchronously within user-gesture handler so popup blockers never block it
    if (typeof window !== 'undefined') {
      window.open(zaloUrl, '_blank', 'noopener,noreferrer');
    }
    const clipboardPromise = navigator.clipboard?.writeText(templateMessage);
    if (clipboardPromise) {
      void clipboardPromise
        .then(() => {
          if (mountedRef.current) {
            setCopiedNotice(
              isVi
                ? isMobile
                  ? 'Đã copy tin nhắn mẫu! Chạm giữ vào khung chat Zalo 0377.472.967 → Dán rồi bấm Gửi.'
                  : 'Đã copy tin nhắn mẫu! Hãy nhấn Ctrl+V dán vào khung chat Zalo 0377.472.967 rồi bấm Gửi.'
                : isMobile
                  ? 'Template copied! Long-press the Zalo 0377.472.967 chat box → Paste and tap Send.'
                  : 'Template copied! Press Ctrl+V in Zalo 0377.472.967 and press Send.',
            );
          }
        })
        .catch(() => {
          if (mountedRef.current) {
            setCopiedNotice(
              isVi
                ? `Vui lòng gửi mã ${displayCode} tới Zalo ${contactFormatted}.`
                : `Please send code ${displayCode} to Zalo ${contactFormatted}.`,
            );
          }
        });
    } else {
      setCopiedNotice(
        isVi
          ? `Vui lòng gửi mã ${displayCode} tới Zalo ${contactFormatted}.`
          : `Please send code ${displayCode} to Zalo ${contactFormatted}.`,
      );
    }
  };

  const handleCopyCodeOnly = async () => {
    try {
      await navigator.clipboard?.writeText(displayCode);
      setCopiedNotice(
        isVi ? `Đã copy mã xác thực ${displayCode}` : `Copied code ${displayCode}`,
      );
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleLogout = async () => {
    setLoggingOut(true);
    try {
      await deactivateLicense();
      onLoggedOut();
    } finally {
      setLoggingOut(false);
    }
  };

  const content = (
    <Stack spacing={2.25} alignItems="center" textAlign="center" sx={{ position: 'relative' }}>
      {asDialog && onCloseToPreview && (
        isMobile ? (
          <Box sx={{ width: '100%', display: 'flex', justifyContent: 'flex-end', mb: -1.5 }}>
            <IconButton
              aria-label={isVi ? 'Đóng về chế độ xem trước' : 'Close to preview mode'}
              onClick={onCloseToPreview}
              disabled={loggingOut}
              data-testid="pending-zalo-close-icon"
              sx={{ minWidth: 40, minHeight: 40 }}
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </Box>
        ) : (
          <IconButton
            aria-label={isVi ? 'Đóng về chế độ xem trước' : 'Close to preview mode'}
            onClick={onCloseToPreview}
            disabled={loggingOut}
            size="small"
            data-testid="pending-zalo-close-icon"
            sx={{ position: 'absolute', top: -6, right: -6 }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        )
      )}

      <Chip
        icon={<VerifiedUserOutlinedIcon />}
        color="warning"
        label={
          isVi
            ? 'Bước cuối: Xác thực Zalo — Miễn phí trải nghiệm sớm - Đầy đủ tính năng'
            : 'Final Step: Verify via Zalo — Free Early Access — Full Features'
        }
        sx={{
          fontWeight: 700,
          maxWidth: '100%',
          height: 'auto',
          '& .MuiChip-label': {
            whiteSpace: 'normal',
            py: 0.5,
          },
        }}
      />

      <Box>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          {isVi ? 'Xác thực Zalo 0377.472.967 để xem giá & xuất file' : 'Verify via Zalo 0377.472.967'}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75, maxWidth: 640, mx: 'auto' }}>
          {isVi ? (
            <>
              Xưởng <strong>{companyName || 'của bạn'}</strong> ({phoneDisplay}) đã đăng ký thành công.
              <strong> Bản nháp báo giá / bản vẽ của bạn đang được giữ nguyên!</strong> Ngay sau khi Admin duyệt Zalo, toàn bộ tính năng SmartCut sẽ được mở khóa không giới hạn (báo giá, Nesting Co-Edge 5 lớp, MiniCAD &amp; 3D STEP).
            </>
          ) : (
            <>
              Workshop <strong>{companyName || 'your workshop'}</strong> ({phoneDisplay}) is registered.
              <strong> Your current quote draft / drawing is safely preserved!</strong> All SmartCut features unlock without daily limits right after Zalo approval.
            </>
          )}
        </Typography>
      </Box>

      {/* Workshop Verification Code Banner */}
      <Box
        sx={{
          width: '100%',
          py: 1.5,
          px: 2,
          borderRadius: 2,
          bgcolor: '#FFF8EB',
          border: '2px dashed #E87527',
        }}
      >
        <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700, letterSpacing: 1 }}>
          {isVi ? 'MÃ XÁC THỰC XƯỞNG CỦA BẠN' : 'YOUR WORKSHOP VERIFICATION CODE'}
        </Typography>
        <Stack direction="row" spacing={1.25} justifyContent="center" alignItems="center" sx={{ mt: 0.5 }}>
          <Typography
            variant="h4"
            data-testid="pending-zalo-code"
            sx={{
              fontFamily: 'ui-monospace, Consolas, monospace',
              fontWeight: 900,
              letterSpacing: 3,
              color: '#101828',
            }}
          >
            {displayCode}
          </Typography>
          <Button
            size="small"
            variant="outlined"
            startIcon={<ContentCopyIcon fontSize="small" />}
            onClick={handleCopyCodeOnly}
            data-testid="pending-zalo-copy-code-btn"
          >
            {isVi ? 'Copy mã' : 'Copy'}
          </Button>
        </Stack>
      </Box>

      {/* Mobile (< 768px): Single-column streamlined Zalo launch (NO redundant QR code!) */}
      {isMobile ? (
        <Paper
          variant="outlined"
          data-testid="pending-zalo-mobile-single-col"
          sx={{
            width: '100%',
            p: 2,
            borderRadius: 2.5,
            bgcolor: '#F8FAFC',
            textAlign: 'center',
          }}
        >
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary" sx={{ lineHeight: 1.5 }}>
              {isVi
                ? `Bấm nút bên dưới để copy mã ${displayCode} và mở thẳng ứng dụng Zalo ${contactFormatted} trên điện thoại rồi bấm Gửi:`
                : `Tap below to copy ${displayCode} and open Zalo ${contactFormatted} directly on your phone:`}
            </Typography>
            <Button
              variant="contained"
              size="large"
              fullWidth
              startIcon={<OpenInNewIcon />}
              onClick={handleCopyAndOpenZalo}
              data-testid="pending-zalo-copy-open-btn"
              sx={{
                minHeight: 48,
                py: 1.25,
                fontWeight: 800,
                borderRadius: 2,
                bgcolor: '#0068FF',
                '&:hover': { bgcolor: '#0052CC' },
                textTransform: 'none',
              }}
            >
              {isVi
                ? `Copy mã ${displayCode} & Mở app Zalo`
                : `Copy Code ${displayCode} & Open Zalo App`}
            </Button>
            <Typography variant="caption" color="text.secondary">
              {isVi
                ? `Zalo ${contactFormatted} • Mở xong chỉ cần dán mã ${displayCode} và bấm Gửi`
                : `Zalo ${contactFormatted} • Paste ${displayCode} and tap Send`}
            </Typography>
          </Stack>
        </Paper>
      ) : (
        /* Tablet & PC (>= 768px): 2-Column PC-Optimized Zalo Verification Grid */
        <Box
          data-testid="pending-zalo-two-col"
          sx={{
            width: '100%',
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 2,
            textAlign: 'left',
          }}
        >
          {/* Column 1: Zalo on Desktop PC (Zalo PC / Zalo Web) */}
          <Paper
            variant="outlined"
            data-testid="pending-zalo-col-pc"
            sx={{
              p: 2,
              borderRadius: 2,
              bgcolor: '#F8FAFC',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
              gap: 1.5,
            }}
          >
            <Stack spacing={1.25}>
              <Stack direction="row" spacing={1} alignItems="center">
                <ComputerIcon color="primary" fontSize="small" />
                <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                  {isVi ? 'Cách 1: Dùng Zalo trên Máy tính' : 'Option 1: Zalo on PC / Web'}
                </Typography>
              </Stack>
              <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.5 }}>
                {isVi
                  ? 'Dành cho máy tính đã mở Zalo PC hoặc Zalo Web: bấm nút bên dưới, sau đó nhấn Ctrl+V dán vào khung chat rồi bấm Gửi.'
                  : 'For Zalo PC / Zalo Web: click the button below, then press Ctrl+V in the chat box and hit Send.'}
              </Typography>
              <Box
                sx={{
                  p: 1.25,
                  borderRadius: 1.5,
                  bgcolor: '#FFFFFF',
                  border: '1px solid #CBD5E1',
                  fontFamily: 'ui-monospace, Consolas, monospace',
                  fontSize: '0.75rem',
                  wordBreak: 'break-word',
                  color: '#1E293B',
                }}
              >
                {templateMessage}
              </Box>
            </Stack>

            <Stack spacing={0.75}>
              <Button
                variant="contained"
                size="medium"
                fullWidth
                startIcon={<OpenInNewIcon />}
                onClick={handleCopyAndOpenZalo}
                data-testid="pending-zalo-copy-open-btn"
                sx={{
                  py: 1.2,
                  fontWeight: 700,
                  bgcolor: '#0068FF',
                  '&:hover': { bgcolor: '#0052CC' },
                }}
              >
                {isVi
                  ? `Copy tin nhắn mẫu & Mở Zalo ${contactFormatted}`
                  : `Copy Template & Open Zalo ${contactFormatted}`}
              </Button>
              <Typography variant="caption" color="text.secondary" sx={{ textAlign: 'center' }}>
                {isVi ? 'Mở xong chỉ cần nhấn Ctrl+V → Enter để gửi' : 'Then press Ctrl+V → Enter to send'}
              </Typography>
            </Stack>
          </Paper>

          {/* Column 2: Zalo on Mobile Phone (Scan QR) */}
          <Paper
            variant="outlined"
            data-testid="pending-zalo-col-mobile"
            sx={{
              p: 2,
              borderRadius: 2,
              bgcolor: '#F8FAFC',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'space-between',
              textAlign: 'center',
              gap: 1.25,
            }}
          >
            <Stack direction="row" spacing={1} alignItems="center">
              <PhoneIphoneIcon color="success" fontSize="small" />
              <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                {isVi ? 'Cách 2: Dùng Zalo trên Điện thoại' : 'Option 2: Zalo on Mobile Phone'}
              </Typography>
            </Stack>

            <Box
              sx={{
                p: 1,
                bgcolor: '#FFFFFF',
                borderRadius: 2,
                border: '1px solid #CBD5E1',
                boxShadow: '0 1px 4px rgba(15,23,42,0.06)',
              }}
            >
              <ZaloQrSvg size={156} />
            </Box>

            <Box
              sx={{
                width: '100%',
                p: 1.25,
                borderRadius: 1.5,
                bgcolor: '#ECFDF5',
                border: '1px solid #A7F3D0',
              }}
            >
              <Typography variant="body2" sx={{ fontWeight: 700, color: '#065F46', lineHeight: 1.45 }}>
                {isVi ? (
                  <>
                    Quét QR bằng Zalo trên điện thoại → chỉ cần nhắn đúng mã{' '}
                    <Box
                      component="span"
                      sx={{
                        fontFamily: 'ui-monospace, Consolas, monospace',
                        px: 0.75,
                        py: 0.15,
                        borderRadius: 1,
                        bgcolor: '#FFFFFF',
                        border: '1px solid #6EE7B7',
                        color: '#047857',
                      }}
                    >
                      {displayCode}
                    </Box>{' '}
                    rồi bấm Gửi
                  </>
                ) : (
                  <>
                    Scan QR with Zalo on your phone → just send the code{' '}
                    <strong>{displayCode}</strong>
                  </>
                )}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
                {isVi
                  ? `Zalo ${contactFormatted} • Không cần gõ câu dài trên điện thoại`
                  : `Zalo ${contactFormatted} • No need to type a long message`}
              </Typography>
            </Box>
          </Paper>
        </Box>
      )}

      {copiedNotice && (
        <Alert severity="success" sx={{ width: '100%', textAlign: 'left' }}>
          {copiedNotice}
        </Alert>
      )}

      {statusMessage && (
        <Alert severity="info" sx={{ width: '100%', textAlign: 'left' }}>
          {statusMessage}
        </Alert>
      )}

      {/* Activation check + Preview Draft actions */}
      <Stack spacing={1.25} sx={{ width: '100%' }}>
        <Button
          variant="contained"
          color="success"
          size="large"
          fullWidth
          disabled={checking}
          startIcon={
            checking ? <CircularProgress size={18} color="inherit" /> : <CheckCircleOutlineIcon />
          }
          onClick={() => void checkActivationStatus(false)}
          data-testid="pending-zalo-check-btn"
          sx={{ py: 1.2, fontWeight: 700 }}
        >
          {checking
            ? isVi
              ? 'Đang kiểm tra kích hoạt...'
              : 'Checking activation...'
            : isVi
              ? 'Tôi đã nhắn Zalo — Kiểm tra kích hoạt ngay'
              : 'I Messaged Zalo — Check Activation Now'}
        </Button>

        {onCloseToPreview && (
          <Button
            variant="outlined"
            color="inherit"
            size="medium"
            fullWidth
            startIcon={<VisibilityOutlinedIcon fontSize="small" />}
            onClick={onCloseToPreview}
            disabled={loggingOut}
            data-testid="pending-zalo-close-preview-btn"
            sx={{ py: 0.9, fontWeight: 600 }}
          >
            {isVi
              ? 'Đóng — Tiếp tục xem bản nháp (chế độ xem trước)'
              : 'Close — Continue Viewing Draft (Preview Mode)'}
          </Button>
        )}
      </Stack>

      <Typography variant="caption" color="text.secondary">
        {isVi
          ? 'Tự động kiểm tra ngầm mỗi 10 giây — ngay khi Admin duyệt, hộp thoại sẽ tự đóng và mở khóa toàn bộ giá cho bản nháp đang mở.'
          : 'Auto-checks every 10 seconds — automatically closes and unlocks pricing for your open draft upon approval.'}
      </Typography>

      <Divider sx={{ width: '100%' }} />

      <Button
        size="small"
        color="inherit"
        startIcon={<LogoutIcon fontSize="small" />}
        onClick={handleLogout}
        disabled={loggingOut}
        data-testid="pending-zalo-logout-btn"
      >
        {isVi ? 'Đăng xuất / Đổi số điện thoại khác' : 'Sign Out / Switch Phone Number'}
      </Button>
    </Stack>
  );

  if (asDialog) {
    return (
      <Dialog
        open={open}
        onClose={loggingOut ? undefined : onCloseToPreview}
        maxWidth="md"
        fullWidth
        fullScreen={isMobile}
        sx={{ zIndex: 1600 }}
        data-testid="saas-pending-zalo-screen"
      >
        <DialogContent
          sx={{
            p: isMobile ? 2 : { xs: 2, sm: 2.75 },
            pb: isMobile ? 'calc(24px + env(safe-area-inset-bottom, 0px))' : undefined,
          }}
        >
          {content}
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Box
      data-testid="saas-pending-zalo-screen"
      sx={{
        minHeight: '100vh',
        bgcolor: '#F5F7FA',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        py: 4,
      }}
    >
      <Container maxWidth="md">
        <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1.5 }}>
          <LanguageToggle />
        </Box>
        <Paper
          elevation={3}
          sx={{
            p: { xs: 3, sm: 4 },
            borderRadius: 2.5,
            border: '1px solid #E2E8F0',
          }}
        >
          {content}
        </Paper>
      </Container>
    </Box>
  );
}
