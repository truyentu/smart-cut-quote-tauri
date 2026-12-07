import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Link,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import VerifiedUserOutlinedIcon from '@mui/icons-material/VerifiedUserOutlined';
import VpnKeyIcon from '@mui/icons-material/VpnKey';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import { useI18n } from '../../i18n';
import { activateLicense, recheckLicense, type LicenseState } from '../../services/licenseService';
import {
  CURRENT_PDPL_CONSENT_VERSION,
  loadStoredSaasSession,
  saasGetMe,
  saasLogin,
  saasRegister,
  saveStoredSaasSession,
  type SaasMeResponse,
} from '../../platform/web/saasApiClient';
import { ZaloQrSvg } from '../SaaS/ZaloQrSvg';
import PrivacyPolicyDialog from '../Legal/PrivacyPolicyDialog';

interface ActivationDialogProps {
  open: boolean;
  onActivated: (state: LicenseState) => void;
  blocking?: boolean;
  onClose?: () => void;
  blockingReason?: string;
  canRecheck?: boolean;
}

const ZALO_PHONE_DIGITS = '0377472967';
const ZALO_PHONE_DISPLAY = '0377.472.967';
const ZALO_URL = `https://zalo.me/${ZALO_PHONE_DIGITS}`;
const POLL_INTERVAL_MS = 10_000;

function formatDesktopActivateError(rawDetail: string, isVi: boolean): string {
  const lower = rawDetail.toLowerCase();
  if (lower.includes('max machines reached') || lower.includes('409')) {
    return isVi
      ? 'Số điện thoại Zalo này đã kích hoạt trên 1 máy tính Windows khác (tối đa 1 máy / 1 SĐT). Vui lòng hủy kích hoạt trên máy cũ hoặc nhắn Zalo 0377.472.967 để được hỗ trợ.'
      : 'This Zalo account is already activated on another Windows PC (max 1 PC per phone). Deactivate the previous PC or contact Zalo 0377.472.967.';
  }
  if (lower.includes('web_trial_not_activatable_on_desktop')) {
    return isVi
      ? 'Tài khoản đang chờ Admin duyệt Zalo 0377.472.967. Sau khi duyệt, bấm Kiểm tra kích hoạt để mở khóa Desktop ngay.'
      : 'Account is awaiting Zalo 0377.472.967 approval before activating Desktop.';
  }
  if (lower.includes('expired')) {
    return isVi
      ? 'Thời hạn gói trải nghiệm sớm / bản quyền đã hết. Vui lòng nhắn Zalo 0377.472.967 để gia hạn hoặc nhập mã bản quyền.'
      : 'Early Access / license period has expired. Please contact Zalo 0377.472.967 or enter a license key.';
  }
  return rawDetail;
}

export default function ActivationDialog({
  open,
  onActivated,
  blocking = true,
  onClose,
  blockingReason,
  canRecheck = false,
}: ActivationDialogProps) {
  const { t, language } = useI18n();
  const isVi = language === 'vi';

  const [modeTab, setModeTab] = useState<'zalo' | 'key'>('zalo');
  const [zaloSubTab, setZaloSubTab] = useState<'register' | 'login'>('register');

  // License key tab state
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);

  // Zalo Early Access tab state
  const [companyName, setCompanyName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [pendingSession, setPendingSession] = useState<{
    accessToken: string;
    me: SaasMeResponse;
  } | null>(() => {
    const stored = loadStoredSaasSession();
    if (
      stored &&
      (stored.me.license.status === 'PendingZalo' ||
        stored.me.verification?.status === 'pending_zalo')
    ) {
      return { accessToken: stored.accessToken, me: stored.me };
    }
    return null;
  });
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null);
  const [pollStatusNotice, setPollStatusNotice] = useState<string | null>(null);
  const inFlightPollRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const activateVerifiedAccountOnDesktop = useCallback(
    async (accessToken: string, me: SaasMeResponse): Promise<boolean> => {
      saveStoredSaasSession({
        accessToken,
        me,
        fetchedAtMs: Date.now(),
      });

      if (me.license.status === 'PendingZalo' || me.verification?.status === 'pending_zalo') {
        if (mountedRef.current) {
          setPendingSession({ accessToken, me });
        }
        return false;
      }

      if (me.license.status === 'Expired' || me.license.status === 'Revoked') {
        throw new Error(
          isVi
            ? 'Tài khoản này đã hết hạn hoặc bị thu hồi. Vui lòng nhắn Zalo 0377.472.967 để gia hạn hoặc nhập mã bản quyền ở tab bên cạnh.'
            : 'This account has expired or been revoked. Please contact Zalo 0377.472.967 or link a license key.',
        );
      }

      const nextState = await activateLicense(me.license.key);
      if (mountedRef.current) {
        setPendingSession(null);
      }
      onActivated(nextState);
      return true;
    },
    [isVi, onActivated],
  );

  const checkPendingZaloApproval = useCallback(
    async (silent: boolean) => {
      if (!pendingSession || inFlightPollRef.current) return;
      inFlightPollRef.current = true;
      if (!silent) {
        setChecking(true);
        setError(null);
        setPollStatusNotice(null);
      }
      try {
        const freshMe = await saasGetMe(pendingSession.accessToken);
        if (!mountedRef.current) return;
        const unlocked = await activateVerifiedAccountOnDesktop(
          pendingSession.accessToken,
          freshMe,
        );
        if (!unlocked && !silent && mountedRef.current) {
          setPollStatusNotice(
            isVi
              ? `Tài khoản vẫn đang chờ Admin đối chiếu tin nhắn Zalo ${ZALO_PHONE_DISPLAY}. Vui lòng gửi mã ${freshMe.verification?.zalo_verify_code || 'SC-XXXX'} rồi bấm kiểm tra lại sau giây lát!`
              : `Still awaiting Zalo ${ZALO_PHONE_DISPLAY} approval. Please send your code and check again shortly.`,
          );
        }
      } catch (err) {
        if (!silent && mountedRef.current) {
          const raw = err instanceof Error ? err.message : String(err);
          setError(formatDesktopActivateError(raw, isVi));
        }
      } finally {
        inFlightPollRef.current = false;
        if (!silent && mountedRef.current) {
          setChecking(false);
        }
      }
    },
    [activateVerifiedAccountOnDesktop, isVi, pendingSession],
  );

  const checkPendingRef = useRef(checkPendingZaloApproval);
  checkPendingRef.current = checkPendingZaloApproval;

  useEffect(() => {
    if (!open || !pendingSession) return;
    const id = window.setInterval(() => {
      void checkPendingRef.current(true);
    }, POLL_INTERVAL_MS);
    return () => window.clearInterval(id);
  }, [open, pendingSession]);

  const handleZaloRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPollStatusNotice(null);

    const trimmedCompany = companyName.trim();
    const trimmedPhone = regPhone.trim();
    if (!trimmedCompany) {
      setError(isVi ? 'Vui lòng nhập tên xưởng / công ty.' : 'Please enter your workshop name.');
      return;
    }
    if (!trimmedPhone) {
      setError(
        isVi
          ? 'Vui lòng nhập Số điện thoại (Zalo) di động Việt Nam.'
          : 'Please enter your Vietnam mobile phone number (Zalo).',
      );
      return;
    }
    if (regPassword.length < 8) {
      setError(isVi ? 'Mật khẩu phải có ít nhất 8 ký tự.' : 'Password must be at least 8 characters.');
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setError(isVi ? 'Mật khẩu xác nhận không khớp.' : 'Password confirmation does not match.');
      return;
    }
    if (!consentAccepted) {
      setError(
        isVi
          ? 'Vui lòng đánh dấu đồng ý Chính sách bảo vệ dữ liệu cá nhân & Điều khoản cấp phép phần mềm trước khi đăng ký.'
          : 'Please check the Privacy Policy & Software License Terms consent box before registering.',
      );
      return;
    }

    setLoading(true);
    try {
      const auth = await saasRegister({
        phone: trimmedPhone,
        password: regPassword,
        company_name: trimmedCompany,
        consent: {
          version: CURRENT_PDPL_CONSENT_VERSION,
          license_account: true,
        },
      });
      await activateVerifiedAccountOnDesktop(auth.access_token, auth);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      setError(formatDesktopActivateError(raw, isVi));
    } finally {
      setLoading(false);
    }
  };

  const handleZaloLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPollStatusNotice(null);

    const identifier = loginIdentifier.trim();
    if (!identifier || !loginPassword) {
      setError(
        isVi
          ? 'Vui lòng nhập Số điện thoại Zalo (hoặc Email) và Mật khẩu.'
          : 'Please enter Zalo phone (or email) and password.',
      );
      return;
    }

    setLoading(true);
    try {
      const auth = await saasLogin({ identifier, password: loginPassword });
      await activateVerifiedAccountOnDesktop(auth.access_token, auth);
    } catch (err) {
      const raw = err instanceof Error ? err.message : String(err);
      setError(formatDesktopActivateError(raw, isVi));
    } finally {
      setLoading(false);
    }
  };

  const handleActivate = async () => {
    const trimmed = key.trim();
    if (!trimmed) {
      setError(t.license.invalidKey);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const state = await activateLicense(trimmed);
      onActivated(state);
    } catch (err) {
      const rawDetail = err instanceof Error ? err.message : String(err);
      const detail = formatDesktopActivateError(rawDetail, isVi);
      setError(`${t.license.invalidKey}${detail ? ` ${detail}` : ''}`);
    } finally {
      setLoading(false);
    }
  };

  const handleRecheck = async () => {
    setChecking(true);
    setError(null);
    try {
      const state = await recheckLicense();
      onActivated(state);
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err);
      setError(detail || t.license.blockedNeedsOnline);
    } finally {
      setChecking(false);
    }
  };

  const displayedError = error ?? blockingReason;

  const verifyCode = pendingSession?.me.verification?.zalo_verify_code || 'SC-XXXX';
  const pendingPhone =
    pendingSession?.me.user.phone_display || pendingSession?.me.user.phone || '';
  const pendingCompany = pendingSession?.me.user.company_name || '';
  const zaloTemplate = `Kich hoat SmartCut Trai nghiem som (Desktop) - Ma: ${verifyCode} - SDT: ${pendingPhone} - Xuong: ${pendingCompany}`.trim();

  const handleCopyAndOpenZalo = () => {
    if (typeof window !== 'undefined') {
      window.open(ZALO_URL, '_blank', 'noopener,noreferrer');
    }
    void navigator.clipboard?.writeText(zaloTemplate).then(() => {
      if (mountedRef.current) {
        setCopiedNotice(
          isVi
            ? `Đã copy tin nhắn mẫu! Dán vào khung chat Zalo ${ZALO_PHONE_DISPLAY} rồi bấm Gửi.`
            : `Copied template! Paste in Zalo ${ZALO_PHONE_DISPLAY} and send.`,
        );
      }
    });
  };

  return (
    <Dialog
      open={open}
      maxWidth="sm"
      fullWidth
      disableEscapeKeyDown={blocking}
      onClose={() => {
        if (!blocking && onClose) {
          onClose();
        }
      }}
    >
      <DialogTitle sx={{ pb: 1 }}>
        <Stack spacing={0.5}>
          <Chip
            size="small"
            color="success"
            variant="outlined"
            icon={<VerifiedUserOutlinedIcon fontSize="small" />}
            label={
              isVi
                ? 'Miễn phí trải nghiệm sớm - Đầy đủ tính năng'
                : 'Free Early Access — Full Features'
            }
            sx={{ alignSelf: 'flex-start', fontWeight: 700 }}
          />
          <Typography variant="h6" sx={{ fontWeight: 700 }}>
            {t.license.activationTitle}
          </Typography>
        </Stack>
      </DialogTitle>

      <DialogContent dividers>
        <Tabs
          value={modeTab}
          onChange={(_e, next: 'zalo' | 'key') => {
            setModeTab(next);
            setError(null);
            setPollStatusNotice(null);
          }}
          variant="fullWidth"
          sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}
        >
          <Tab
            value="zalo"
            icon={<VerifiedUserOutlinedIcon fontSize="small" />}
            iconPosition="start"
            data-testid="desktop-activate-tab-zalo"
            label={isVi ? 'Kích hoạt qua Zalo (Miễn phí)' : 'Free Zalo Activation'}
          />
          <Tab
            value="key"
            icon={<VpnKeyIcon fontSize="small" />}
            iconPosition="start"
            data-testid="desktop-activate-tab-key"
            label={isVi ? 'Nhập mã bản quyền (SCQ-...)' : 'Enter License Key'}
          />
        </Tabs>

        {displayedError && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {displayedError}
          </Alert>
        )}

        {modeTab === 'zalo' ? (
          pendingSession ? (
            <Stack spacing={2} alignItems="center" textAlign="center">
              <Alert severity="info" sx={{ width: '100%', textAlign: 'left' }}>
                {isVi ? (
                  <>
                    Xưởng <strong>{pendingCompany}</strong> ({pendingPhone}) đã đăng ký thành công.
                    Nhắn mã bên dưới tới Zalo <strong>{ZALO_PHONE_DISPLAY}</strong> — ngay khi Admin duyệt, bản Desktop sẽ tự động kích hoạt (tối đa 1 máy / 1 SĐT, chứng chỉ offline 30 ngày).
                  </>
                ) : (
                  <>
                    Workshop <strong>{pendingCompany}</strong> ({pendingPhone}) is registered. Send the code below to Zalo <strong>{ZALO_PHONE_DISPLAY}</strong> to activate this PC (max 1 PC per phone, 30-day offline lease).
                  </>
                )}
              </Alert>

              <Paper
                variant="outlined"
                sx={{
                  width: '100%',
                  p: 1.75,
                  borderRadius: 2,
                  bgcolor: '#FFF8EB',
                  border: '2px dashed #E87527',
                }}
              >
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
                  {isVi ? 'MÃ XÁC THỰC XƯỞNG' : 'WORKSHOP VERIFICATION CODE'}
                </Typography>
                <Stack direction="row" spacing={1} justifyContent="center" alignItems="center" sx={{ mt: 0.5 }}>
                  <Typography
                    variant="h4"
                    sx={{ fontFamily: 'ui-monospace, Consolas, monospace', fontWeight: 900, letterSpacing: 2.5 }}
                  >
                    {verifyCode}
                  </Typography>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<ContentCopyIcon fontSize="small" />}
                    onClick={() => {
                      void navigator.clipboard?.writeText(verifyCode);
                      setCopiedNotice(isVi ? `Đã copy mã ${verifyCode}` : `Copied ${verifyCode}`);
                    }}
                  >
                    {isVi ? 'Copy mã' : 'Copy'}
                  </Button>
                </Stack>
              </Paper>

              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems="center" sx={{ width: '100%' }}>
                <Box
                  sx={{
                    p: 1,
                    bgcolor: '#FFFFFF',
                    borderRadius: 2,
                    border: '1px solid #CBD5E1',
                    flexShrink: 0,
                  }}
                >
                  <ZaloQrSvg size={136} />
                </Box>
                <Stack spacing={1.25} sx={{ flex: 1, textAlign: 'left' }}>
                  <Typography variant="body2" color="text.secondary">
                    {isVi
                      ? `Quét QR bằng Zalo điện thoại và nhắn mã ${verifyCode}, hoặc bấm nút dưới để mở Zalo PC:`
                      : `Scan QR with Zalo mobile and send ${verifyCode}, or click below to open Zalo:`}
                  </Typography>
                  <Button
                    variant="contained"
                    startIcon={<OpenInNewIcon />}
                    onClick={handleCopyAndOpenZalo}
                    sx={{ bgcolor: '#0068FF', '&:hover': { bgcolor: '#0052CC' }, fontWeight: 700 }}
                  >
                    {isVi
                      ? `Copy mẫu & Mở Zalo ${ZALO_PHONE_DISPLAY}`
                      : `Copy Template & Open Zalo ${ZALO_PHONE_DISPLAY}`}
                  </Button>
                  <Button
                    variant="contained"
                    color="success"
                    disabled={checking}
                    startIcon={
                      checking ? <CircularProgress size={16} color="inherit" /> : <CheckCircleOutlineIcon />
                    }
                    onClick={() => void checkPendingZaloApproval(false)}
                    data-testid="desktop-pending-zalo-check-btn"
                  >
                    {checking
                      ? isVi
                        ? 'Đang kiểm tra...'
                        : 'Checking...'
                      : isVi
                        ? 'Tôi đã nhắn Zalo — Kích hoạt ngay'
                        : 'I Messaged Zalo — Activate Now'}
                  </Button>
                </Stack>
              </Stack>

              {copiedNotice && (
                <Alert severity="success" sx={{ width: '100%', textAlign: 'left' }}>
                  {copiedNotice}
                </Alert>
              )}
              {pollStatusNotice && (
                <Alert severity="info" sx={{ width: '100%', textAlign: 'left' }}>
                  {pollStatusNotice}
                </Alert>
              )}

              <Button
                size="small"
                color="inherit"
                onClick={() => {
                  saveStoredSaasSession(null);
                  setPendingSession(null);
                  setError(null);
                }}
              >
                {isVi ? 'Đổi số điện thoại Zalo khác' : 'Use a different Zalo phone'}
              </Button>
            </Stack>
          ) : (
            <Stack spacing={1.75}>
              <Alert severity="info" sx={{ py: 0.75 }}>
                {isVi
                  ? 'Đăng ký hoặc đăng nhập bằng SĐT Zalo để mở khóa Miễn phí trải nghiệm sớm - Đầy đủ tính năng (tối đa 1 máy tính / 1 SĐT, chứng chỉ offline 30 ngày, dùng chung tài khoản với Web App).'
                  : 'Sign up or sign in with your Zalo phone to unlock Free Early Access — Full Features (max 1 PC per phone, 30-day offline lease, shared with Web App).'}
              </Alert>

              <Stack direction="row" spacing={1}>
                <Button
                  size="small"
                  variant={zaloSubTab === 'register' ? 'contained' : 'outlined'}
                  onClick={() => {
                    setZaloSubTab('register');
                    setError(null);
                  }}
                >
                  {isVi ? 'Đăng ký SĐT Zalo mới' : 'New Zalo Account'}
                </Button>
                <Button
                  size="small"
                  variant={zaloSubTab === 'login' ? 'contained' : 'outlined'}
                  onClick={() => {
                    setZaloSubTab('login');
                    setError(null);
                  }}
                >
                  {isVi ? 'Đã có tài khoản Web/Zalo' : 'Existing Zalo Account'}
                </Button>
              </Stack>

              {zaloSubTab === 'register' ? (
                <Box component="form" onSubmit={handleZaloRegister} noValidate>
                  <Stack spacing={1.5}>
                    <TextField
                      required
                      fullWidth
                      size="small"
                      label={isVi ? 'Tên xưởng / Công ty' : 'Workshop / Company Name'}
                      placeholder={isVi ? 'VD: Xưởng Cơ Khí Laser Minh Phát' : 'Workshop name'}
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      disabled={loading}
                    />
                    <TextField
                      required
                      fullWidth
                      size="small"
                      type="tel"
                      label={isVi ? 'Số điện thoại (Zalo)' : 'Phone Number (Zalo)'}
                      placeholder="VD: 0912345678"
                      value={regPhone}
                      onChange={(e) => setRegPhone(e.target.value)}
                      disabled={loading}
                    />
                    <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25}>
                      <TextField
                        required
                        fullWidth
                        size="small"
                        type="password"
                        label={isVi ? 'Mật khẩu (≥ 8 ký tự)' : 'Password (min 8 chars)'}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        disabled={loading}
                      />
                      <TextField
                        required
                        fullWidth
                        size="small"
                        type="password"
                        label={isVi ? 'Nhập lại mật khẩu' : 'Confirm Password'}
                        value={regConfirmPassword}
                        onChange={(e) => setRegConfirmPassword(e.target.value)}
                        disabled={loading}
                      />
                    </Stack>
                    <FormControlLabel
                      sx={{ alignItems: 'flex-start', m: 0 }}
                      control={
                        <Checkbox
                          size="small"
                          checked={consentAccepted}
                          onChange={(e) => setConsentAccepted(e.target.checked)}
                          disabled={loading}
                          inputProps={{
                            'data-testid': 'desktop-activate-consent-checkbox',
                          } as React.InputHTMLAttributes<HTMLInputElement>}
                          sx={{ pt: 0.25 }}
                        />
                      }
                      label={
                        <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.45 }}>
                          {isVi ? (
                            <>
                              Tôi đồng ý cung cấp <strong>Tên xưởng &amp; SĐT Zalo</strong> để cấp phép sử dụng phần mềm SmartCut theo{' '}
                              <Link
                                component="button"
                                type="button"
                                underline="hover"
                                onClick={() => setPrivacyOpen(true)}
                                sx={{ fontWeight: 700, verticalAlign: 'baseline' }}
                              >
                                Chính sách bảo vệ dữ liệu cá nhân &amp; Điều khoản sử dụng
                              </Link>
                              . (100% báo giá &amp; bản vẽ CAD lưu cục bộ trên máy này.)
                            </>
                          ) : (
                            <>
                              I consent to providing my <strong>Workshop Name &amp; Phone</strong> for SmartCut licensing under the{' '}
                              <Link
                                component="button"
                                type="button"
                                underline="hover"
                                onClick={() => setPrivacyOpen(true)}
                                sx={{ fontWeight: 700, verticalAlign: 'baseline' }}
                              >
                                Privacy Policy &amp; Software License Terms
                              </Link>
                              . (100% of quotes &amp; CAD files stay locally on this PC.)
                            </>
                          )}
                        </Typography>
                      }
                    />
                    <Button
                      type="submit"
                      variant="contained"
                      size="large"
                      fullWidth
                      disabled={loading || !consentAccepted}
                      data-testid="desktop-zalo-reg-submit"
                      sx={{ fontWeight: 700 }}
                    >
                      {loading
                        ? isVi
                          ? 'Đang tạo mã xác thực Zalo...'
                          : 'Creating Zalo code...'
                        : isVi
                          ? 'Đăng ký & Lấy mã xác thực Zalo'
                          : 'Register & Get Zalo Verification Code'}
                    </Button>
                  </Stack>
                </Box>
              ) : (
                <Box component="form" onSubmit={handleZaloLogin} noValidate>
                  <Stack spacing={1.5}>
                    <TextField
                      required
                      fullWidth
                      size="small"
                      label={isVi ? 'Số điện thoại Zalo (hoặc Email)' : 'Zalo Phone (or Email)'}
                      placeholder="VD: 0912345678"
                      value={loginIdentifier}
                      onChange={(e) => setLoginIdentifier(e.target.value)}
                      disabled={loading}
                    />
                    <TextField
                      required
                      fullWidth
                      size="small"
                      type="password"
                      label={isVi ? 'Mật khẩu' : 'Password'}
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      disabled={loading}
                    />
                    <Button
                      type="submit"
                      variant="contained"
                      size="large"
                      fullWidth
                      disabled={loading}
                      data-testid="desktop-zalo-login-submit"
                      sx={{ fontWeight: 700 }}
                    >
                      {loading
                        ? isVi
                          ? 'Đang đăng nhập & kích hoạt máy...'
                          : 'Signing in & activating PC...'
                        : isVi
                          ? 'Đăng nhập & Kích hoạt Desktop'
                          : 'Sign In & Activate Desktop'}
                    </Button>
                  </Stack>
                </Box>
              )}
            </Stack>
          )
        ) : (
          <Stack spacing={1.5}>
            <Typography variant="body2" color="text.secondary">
              {canRecheck && blockingReason ? t.license.blockedNeedsOnline : t.license.activationDesc}
            </Typography>
            {canRecheck && (
              <Typography variant="caption" color="text.secondary">
                {t.license.enterNewKeyOptional}
              </Typography>
            )}
            <TextField
              autoFocus
              fullWidth
              label={t.license.enterKey}
              value={key}
              onChange={(event) => setKey(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  void handleActivate();
                }
              }}
            />
          </Stack>
        )}
      </DialogContent>

      <DialogActions sx={{ px: 2.5, py: 1.5 }}>
        {!blocking && onClose && (
          <Button onClick={onClose} color="inherit" disabled={loading || checking}>
            {t.common.close}
          </Button>
        )}
        <Box sx={{ flexGrow: 1 }} />
        {canRecheck && (
          <Button onClick={handleRecheck} variant="outlined" disabled={checking || loading}>
            {checking ? t.license.checking : t.license.recheck}
          </Button>
        )}
        {modeTab === 'key' && (
          <Button onClick={handleActivate} variant="contained" disabled={loading}>
            {loading ? t.license.activating : t.license.activate}
          </Button>
        )}
      </DialogActions>
      <PrivacyPolicyDialog open={privacyOpen} onClose={() => setPrivacyOpen(false)} />
    </Dialog>
  );
}
