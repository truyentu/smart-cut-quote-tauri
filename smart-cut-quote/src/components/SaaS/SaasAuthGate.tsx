import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Container,
  Dialog,
  DialogContent,
  Divider,
  FormControlLabel,
  IconButton,
  Link as MuiLink,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import AppRegistrationIcon from '@mui/icons-material/AppRegistration';
import LockResetIcon from '@mui/icons-material/LockReset';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CloseIcon from '@mui/icons-material/Close';
import LanguageToggle from '../Layout/LanguageToggle';
import { useI18n } from '../../i18n';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import { getWebCloudSyncManager } from '../../platform';
import { mapSaasMeToLicenseState } from '../../platform/web/WebLicenseService';
import {
  CURRENT_PDPL_CONSENT_VERSION,
  saasResetPassword,
} from '../../platform/web/saasApiClient';
import PrivacyPolicyDialog from '../Legal/PrivacyPolicyDialog';
import type { LicenseState } from '../../services/licenseService';
import type { WebGuestPromptReason } from '../../services/webGuestMode';

export interface SaasAuthGateProps {
  onAuthenticated: (state: LicenseState) => void;
  asDialog?: boolean;
  open?: boolean;
  onClose?: () => void | Promise<void>;
  initialTab?: 'login' | 'register';
  promptReason?: WebGuestPromptReason;
  externalNotice?: string | null;
  requiresLocalWipeOnClose?: boolean;
}

function resolveReasonBanner(
  reason: WebGuestPromptReason | undefined,
  isVi: boolean,
): string | null {
  switch (reason) {
    case 'view_price':
      return isVi
        ? 'Đăng ký qua SĐT Zalo để kích hoạt Miễn phí trải nghiệm sớm - Đầy đủ tính năng và mở khóa toàn bộ báo giá chi tiết. Bản nháp hiện tại được giữ nguyên 100%!'
        : 'Sign up via Zalo phone for Free Early Access — Full Features to unlock detailed pricing. Your current draft is preserved 100%!';
    case 'export_pdf':
    case 'export_excel':
    case 'copy_zalo':
    case 'export_jobsheet':
    case 'export_dxf':
    case 'export_report':
      return isVi
        ? 'Đăng ký qua SĐT Zalo để mở khóa Miễn phí trải nghiệm sớm - Đầy đủ tính năng và xuất file PDF / Excel / DXF CAM 5 lớp & Phiếu lệnh cắt. Bản nháp đang mở được bảo toàn nguyên vẹn!'
        : 'Sign up via Zalo phone for Free Early Access — Full Features to export PDF / Excel / 5-layer CAM DXF & Job Sheets. Your current draft stays intact!';
    case 'edit_cost':
      return isVi
        ? 'Đăng ký qua SĐT Zalo để mở khóa Miễn phí trải nghiệm sớm - Đầy đủ tính năng, xem & chỉnh sửa chi tiết bảng giá gia công.'
        : 'Sign up via Zalo phone for Free Early Access — Full Features to view and edit cost breakdowns.';
    case 'minicad_export':
      return isVi
        ? 'Đăng ký qua SĐT Zalo để mở khóa Miễn phí trải nghiệm sớm - Đầy đủ tính năng, lưu & xuất file DXF / PDF từ MiniCAD 2D. Bản vẽ đang mở được giữ nguyên!'
        : 'Sign up via Zalo phone for Free Early Access — Full Features to save & export DXF / PDF files from MiniCAD 2D. Your open drawing stays intact!';
    case 'step_guest_limit':
      return isVi
        ? 'Chế độ xem thử nhanh hỗ trợ file 3D .STEP tối đa 15 MB. Đăng ký qua SĐT Zalo để mở Miễn phí trải nghiệm sớm - Đầy đủ tính năng, trải phẳng cụm lắp ghép 3D tới 80 MB và xuất .DXF chuẩn CypCut!'
        : 'Guest preview supports 3D .STEP files up to 15 MB. Sign up via Zalo phone for Free Early Access — Full Features to unfold 3D assemblies up to 80 MB and export CypCut .DXF files!';
    case 'session_expired':
      return isVi
        ? 'Phiên đăng nhập đã hết hiệu lực. Vui lòng đăng nhập lại để tiếp tục đồng bộ dữ liệu xưởng.'
        : 'Your session expired. Please sign in again to continue syncing your workspace.';
    default:
      return null;
  }
}

export default function SaasAuthGate({
  onAuthenticated,
  asDialog = false,
  open = true,
  onClose,
  initialTab,
  promptReason,
  externalNotice,
  requiresLocalWipeOnClose = false,
}: SaasAuthGateProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const { isMobile } = useResponsiveLayout();

  const [tab, setTab] = useState<'login' | 'register'>(
    initialTab ?? (asDialog ? 'register' : 'login'),
  );
  const [forgotMode, setForgotMode] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoNotice, setInfoNotice] = useState<string | null>(externalNotice ?? null);

  // Login fields (Phone or legacy Email — backward compatible with existing Email accounts)
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register fields (Phone-only streamlined registration — NO Email field)
  const [companyName, setCompanyName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  // PDPL Luật 91/2025: Consent checkbox MUST default to unchecked (false)
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  // Reset password fields (Phone or legacy Email)
  const [resetPhone, setResetPhone] = useState('');
  const [resetCode, setResetCode] = useState('');
  const [resetNewPassword, setResetNewPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');

  useEffect(() => {
    if (!asDialog || !open) return;
    setTab(initialTab ?? 'register');
    setForgotMode(false);
    setError(null);
    setInfoNotice(externalNotice ?? null);
  }, [asDialog, open, initialTab, externalNotice]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoNotice(null);
    const identifier = loginIdentifier.trim();
    if (!identifier || !loginPassword) {
      setError(
        isVi
          ? 'Vui lòng nhập Số điện thoại (hoặc Email) và Mật khẩu.'
          : 'Please enter Phone (or Email) and Password.',
      );
      return;
    }

    const syncMgr = getWebCloudSyncManager();
    if (!syncMgr) {
      setError('CloudSyncManager chưa sẵn sàng.');
      return;
    }

    setLoading(true);
    try {
      const auth = await syncMgr.loginAccount({ identifier, password: loginPassword });
      onAuthenticated(mapSaasMeToLicenseState(auth));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoNotice(null);

    const trimmedCompany = companyName.trim();
    const trimmedPhone = regPhone.trim();

    if (!trimmedCompany) {
      setError(
        isVi
          ? 'Vui lòng nhập tên xưởng hoặc công ty.'
          : 'Please enter your workshop/company name.',
      );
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
      setError(
        isVi ? 'Mật khẩu phải có ít nhất 8 ký tự.' : 'Password must be at least 8 characters.',
      );
      return;
    }
    if (regPassword !== regConfirmPassword) {
      setError(
        isVi ? 'Mật khẩu xác nhận không khớp.' : 'Password confirmation does not match.',
      );
      return;
    }
    if (!consentAccepted) {
      setError(
        isVi
          ? 'Vui lòng tích ô đồng ý với Chính sách bảo vệ dữ liệu cá nhân & Điều khoản cấp phép trước khi đăng ký.'
          : 'Please check the consent box for the Personal Data Protection Policy & License Terms before registering.',
      );
      return;
    }

    const syncMgr = getWebCloudSyncManager();
    if (!syncMgr) {
      setError('CloudSyncManager chưa sẵn sàng.');
      return;
    }

    setLoading(true);
    try {
      const auth = await syncMgr.registerAccount({
        phone: trimmedPhone,
        password: regPassword,
        company_name: trimmedCompany,
        consent: {
          version: CURRENT_PDPL_CONSENT_VERSION,
          license_account: true,
        },
      });
      onAuthenticated(mapSaasMeToLicenseState(auth));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoNotice(null);

    const phone = resetPhone.trim();
    const code = resetCode.trim().toUpperCase();
    if (!phone) {
      setError(
        isVi
          ? 'Vui lòng nhập Số điện thoại (hoặc Email) đã đăng ký.'
          : 'Please enter your registered phone number (or email).',
      );
      return;
    }
    if (!code) {
      setError(
        isVi
          ? 'Vui lòng nhập mã đặt lại mật khẩu nhận qua Zalo 0377.472.967.'
          : 'Please enter the one-time reset code from Zalo 0377.472.967.',
      );
      return;
    }
    if (resetNewPassword.length < 8) {
      setError(
        isVi ? 'Mật khẩu mới phải có ít nhất 8 ký tự.' : 'New password must be at least 8 characters.',
      );
      return;
    }
    if (resetNewPassword !== resetConfirmPassword) {
      setError(
        isVi ? 'Xác nhận mật khẩu mới không khớp.' : 'New password confirmation does not match.',
      );
      return;
    }

    setLoading(true);
    try {
      await saasResetPassword({
        phone,
        reset_code: code,
        new_password: resetNewPassword,
      });
      setLoginIdentifier(phone);
      setLoginPassword('');
      setResetCode('');
      setResetNewPassword('');
      setResetConfirmPassword('');
      setForgotMode(false);
      setTab('login');
      setInfoNotice(
        isVi
          ? 'Đặt lại mật khẩu thành công! Vui lòng đăng nhập bằng mật khẩu mới.'
          : 'Password reset successful! Please sign in with your new password.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const reasonBanner = resolveReasonBanner(promptReason, isVi);

  const formCardContent = (
    <>
      <Stack spacing={0.75} sx={{ mb: 2, textAlign: 'center', position: 'relative' }}>
        {asDialog && onClose && (
          isMobile ? (
            <Box sx={{ width: '100%', display: 'flex', justifyContent: 'flex-end', mb: -1 }}>
              <IconButton
                aria-label={isVi ? 'Đóng hộp thoại' : 'Close dialog'}
                onClick={() => {
                  void onClose();
                }}
                disabled={loading}
                data-testid="saas-auth-close-icon"
                sx={{ minWidth: 40, minHeight: 40 }}
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            </Box>
          ) : (
            <IconButton
              aria-label={isVi ? 'Đóng hộp thoại' : 'Close dialog'}
              onClick={() => {
                void onClose();
              }}
              disabled={loading}
              size="small"
              data-testid="saas-auth-close-icon"
              sx={{ position: 'absolute', top: -6, right: -6 }}
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          )
        )}
        <Typography
          variant="overline"
          sx={{ letterSpacing: 2, color: 'text.secondary', fontWeight: 700 }}
        >
          KAMIRAINDUSTRIES • LOCAL-FIRST WORKSPACE
        </Typography>
        <Typography variant="h5" sx={{ fontWeight: 700 }}>
          SmartCut Web App
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {isVi
            ? 'Báo giá cắt Laser/CNC, đọc .DXF/.DWG, MiniCAD 2D & Xếp phôi chạy cục bộ — 100% dữ liệu lưu trên máy xưởng'
            : 'Local-First Laser/CNC Quoting, .DXF/.DWG, MiniCAD 2D & Hybrid Nesting — 100% data stays on your device'}
        </Typography>
      </Stack>

      {reasonBanner && !forgotMode && (
        <Alert
          severity="warning"
          sx={{ mb: 2 }}
          data-testid="saas-auth-reason-banner"
        >
          {reasonBanner}
        </Alert>
      )}

      {!forgotMode && (
        <Tabs
          value={tab}
          onChange={(_e, next) => {
            setTab(next);
            setError(null);
            setInfoNotice(null);
          }}
          variant="fullWidth"
          sx={{ mb: 2.5, borderBottom: 1, borderColor: 'divider' }}
        >
          <Tab
            value="register"
            data-testid="saas-tab-register"
            icon={<AppRegistrationIcon fontSize="small" />}
            iconPosition="start"
            label={isVi ? 'Miễn phí trải nghiệm sớm' : 'Free Early Access'}
          />
          <Tab
            value="login"
            data-testid="saas-tab-login"
            icon={<LockOutlinedIcon fontSize="small" />}
            iconPosition="start"
            label={isVi ? 'Đăng nhập Xưởng' : 'Workshop Sign In'}
          />
        </Tabs>
      )}

      {infoNotice && (
        <Alert severity="success" sx={{ mb: 2 }} data-testid="saas-auth-success">
          {infoNotice}
        </Alert>
      )}

      {error && (
        <Alert severity="error" sx={{ mb: 2 }} data-testid="saas-auth-error">
          {error}
        </Alert>
      )}

      {forgotMode ? (
        <Box component="form" onSubmit={handleResetPassword} noValidate data-testid="saas-forgot-form">
          <Stack spacing={2}>
            <Alert severity="info" icon={<LockResetIcon fontSize="small" />}>
              {isVi ? (
                <>
                  Nhắn tin tới Zalo <strong>0377.472.967</strong> từ số điện thoại đã đăng ký để
                  nhận <strong>mã đặt lại mật khẩu 1 lần</strong> (hiệu lực 15 phút).
                </>
              ) : (
                <>
                  Message Zalo <strong>0377.472.967</strong> from your registered phone to
                  receive a <strong>one-time reset code</strong> (valid 15 minutes).
                </>
              )}
              <Box sx={{ mt: 1 }}>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<OpenInNewIcon fontSize="small" />}
                  href="https://zalo.me/0377472967"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  {isVi ? 'Mở Zalo 0377.472.967' : 'Open Zalo 0377.472.967'}
                </Button>
              </Box>
            </Alert>

            <TextField
              required
              fullWidth
              type="text"
              label={
                isVi
                  ? 'Số điện thoại (Zalo) hoặc Email đã đăng ký'
                  : 'Registered Phone (Zalo) or Email'
              }
              placeholder={isVi ? '0912345678 hoặc email@xuong.vn' : '0912345678 or email@workshop.vn'}
              value={resetPhone}
              onChange={(e) => setResetPhone(e.target.value)}
              disabled={loading}
              slotProps={{ htmlInput: { 'data-testid': 'saas-reset-phone' } }}
            />
            <TextField
              required
              fullWidth
              label={isVi ? 'Mã đặt lại mật khẩu (VD: RS-XXXXXX)' : 'One-Time Reset Code'}
              placeholder="RS-XXXXXX"
              value={resetCode}
              onChange={(e) => setResetCode(e.target.value)}
              disabled={loading}
              slotProps={{ htmlInput: { 'data-testid': 'saas-reset-code' } }}
            />
            <TextField
              required
              fullWidth
              type="password"
              label={isVi ? 'Mật khẩu mới (tối thiểu 8 ký tự)' : 'New Password (min 8 chars)'}
              value={resetNewPassword}
              onChange={(e) => setResetNewPassword(e.target.value)}
              disabled={loading}
              slotProps={{ htmlInput: { 'data-testid': 'saas-reset-new-password' } }}
            />
            <TextField
              required
              fullWidth
              type="password"
              label={isVi ? 'Nhập lại mật khẩu mới' : 'Confirm New Password'}
              value={resetConfirmPassword}
              onChange={(e) => setResetConfirmPassword(e.target.value)}
              disabled={loading}
              slotProps={{ htmlInput: { 'data-testid': 'saas-reset-confirm-password' } }}
            />
            <Button
              type="submit"
              variant="contained"
              size="large"
              fullWidth
              disabled={loading}
              data-testid="saas-reset-submit"
              sx={{ py: 1.25, fontWeight: 600 }}
            >
              {loading
                ? isVi
                  ? 'Đang đổi mật khẩu...'
                  : 'Resetting password...'
                : isVi
                  ? 'Xác nhận đổi mật khẩu mới'
                  : 'Reset Password'}
            </Button>
            <Button
              type="button"
              color="inherit"
              startIcon={<ArrowBackIcon />}
              onClick={() => {
                setForgotMode(false);
                setError(null);
              }}
            >
              {isVi ? 'Quay lại Đăng nhập' : 'Back to Sign In'}
            </Button>
          </Stack>
        </Box>
      ) : tab === 'login' ? (
        <Box component="form" onSubmit={handleLogin} noValidate>
          <Stack spacing={2}>
            <TextField
              required
              fullWidth
              type="text"
              label={isVi ? 'Số điện thoại (hoặc Email cũ)' : 'Phone Number (or Legacy Email)'}
              placeholder={isVi ? 'VD: 0912345678 hoặc email@xuong.vn' : 'e.g. 0912345678 or email@workshop.vn'}
              autoComplete="username"
              value={loginIdentifier}
              onChange={(e) => setLoginIdentifier(e.target.value)}
              disabled={loading}
              slotProps={{ htmlInput: { 'data-testid': 'saas-login-email' } }}
            />
            <TextField
              required
              fullWidth
              type="password"
              label={isVi ? 'Mật khẩu' : 'Password'}
              autoComplete="current-password"
              value={loginPassword}
              onChange={(e) => setLoginPassword(e.target.value)}
              disabled={loading}
              slotProps={{ htmlInput: { 'data-testid': 'saas-login-password' } }}
            />
            <Button
              type="submit"
              variant="contained"
              size="large"
              fullWidth
              disabled={loading}
              data-testid="saas-login-submit"
              sx={{ py: 1.3, fontWeight: 600 }}
            >
              {loading ? (
                <Stack direction="row" spacing={1} alignItems="center">
                  <CircularProgress size={18} color="inherit" />
                  <span>
                    {isVi
                      ? 'Đang xác thực tài khoản bản quyền...'
                      : 'Signing in & verifying license...'}
                  </span>
                </Stack>
              ) : isVi ? (
                'Đăng nhập Xưởng'
              ) : (
                'Sign In'
              )}
            </Button>
            <Box sx={{ textAlign: 'right' }}>
              <MuiLink
                component="button"
                type="button"
                variant="body2"
                data-testid="saas-forgot-password-btn"
                onClick={() => {
                  setForgotMode(true);
                  setError(null);
                  setInfoNotice(null);
                  if (loginIdentifier.trim()) {
                    setResetPhone(loginIdentifier.trim());
                  }
                }}
              >
                {isVi ? 'Quên mật khẩu? (Nhận mã qua Zalo 0377.472.967)' : 'Forgot password?'}
              </MuiLink>
            </Box>
          </Stack>
        </Box>
      ) : (
        <Box component="form" onSubmit={handleRegister} noValidate>
          <Stack spacing={1.75}>
            <Alert severity="info" icon={<ShieldOutlinedIcon fontSize="small" />}>
              {isVi
                ? 'Chỉ cần Số điện thoại Zalo — không cần Email! Dữ liệu báo giá, khách hàng & bản vẽ CAD của xưởng được lưu 100% cục bộ trên máy của bạn (không tải lên máy chủ SmartCut).'
                : 'Zalo phone number only — no email required! All quotes, workshop clients & CAD drawings remain 100% local on your device (never uploaded to SmartCut servers).'}
            </Alert>
            <TextField
              required
              fullWidth
              label={isVi ? 'Tên xưởng / Công ty' : 'Workshop / Company Name'}
              placeholder={isVi ? 'VD: Xưởng Cơ Khí Laser Minh Phát' : 'e.g. Minh Phat Laser Workshop'}
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              disabled={loading}
              slotProps={{ htmlInput: { 'data-testid': 'saas-reg-company' } }}
            />
            <TextField
              required
              fullWidth
              type="tel"
              label={isVi ? 'Số điện thoại (Zalo)' : 'Phone Number (Zalo)'}
              placeholder="VD: 0912345678"
              autoComplete="tel"
              value={regPhone}
              onChange={(e) => setRegPhone(e.target.value)}
              disabled={loading}
              slotProps={{ htmlInput: { 'data-testid': 'saas-reg-phone', inputMode: 'tel' } }}
            />
            <TextField
              required
              fullWidth
              type="password"
              label={isVi ? 'Mật khẩu (tối thiểu 8 ký tự)' : 'Password (min 8 chars)'}
              autoComplete="new-password"
              value={regPassword}
              onChange={(e) => setRegPassword(e.target.value)}
              disabled={loading}
              slotProps={{ htmlInput: { 'data-testid': 'saas-reg-password' } }}
            />
            <TextField
              required
              fullWidth
              type="password"
              label={isVi ? 'Nhập lại mật khẩu' : 'Confirm Password'}
              autoComplete="new-password"
              value={regConfirmPassword}
              onChange={(e) => setRegConfirmPassword(e.target.value)}
              disabled={loading}
              slotProps={{ htmlInput: { 'data-testid': 'saas-reg-confirm-password' } }}
            />
            <FormControlLabel
              sx={{ alignItems: 'flex-start', m: 0 }}
              control={
                <Checkbox
                  size="small"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  disabled={loading}
                  sx={{ pt: 0.25 }}
                  inputProps={{ 'data-testid': 'saas-reg-consent-checkbox' } as React.InputHTMLAttributes<HTMLInputElement>}
                />
              }
              label={
                <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.45 }}>
                  {isVi ? (
                    <>
                      Tôi đồng ý cho SmartCut (KamiraIndustries) thu thập và lưu trữ <strong>Tên xưởng</strong> và{' '}
                      <strong>SĐT Zalo</strong> chỉ nhằm mục đích tạo tài khoản, xác thực và cấp phép sử dụng phần mềm; tôi hiểu rằng dữ liệu báo giá &amp; bản vẽ CAD được lưu cục bộ trên máy của tôi theo{' '}
                      <MuiLink
                        component="button"
                        type="button"
                        variant="caption"
                        onClick={() => setPrivacyOpen(true)}
                        data-testid="saas-reg-privacy-link"
                        sx={{ fontWeight: 600, verticalAlign: 'baseline' }}
                      >
                        Chính sách bảo vệ dữ liệu cá nhân &amp; Điều khoản cấp phép
                      </MuiLink>
                      .
                    </>
                  ) : (
                    <>
                      I consent to SmartCut (KamiraIndustries) collecting and storing my{' '}
                      <strong>Workshop Name</strong> and <strong>Zalo Phone</strong> solely for account creation, verification, and software licensing; I understand that workshop quotes &amp; CAD files stay locally on my device under the{' '}
                      <MuiLink
                        component="button"
                        type="button"
                        variant="caption"
                        onClick={() => setPrivacyOpen(true)}
                        data-testid="saas-reg-privacy-link"
                        sx={{ fontWeight: 600, verticalAlign: 'baseline' }}
                      >
                        Personal Data Protection Policy &amp; License Terms
                      </MuiLink>
                      .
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
              data-testid="saas-reg-submit"
              sx={{ py: 1.3, fontWeight: 600 }}
            >
              {loading ? (
                <Stack direction="row" spacing={1} alignItems="center">
                  <CircularProgress size={18} color="inherit" />
                  <span>
                    {isVi
                      ? 'Đang tạo tài khoản & mã xác thực Zalo...'
                      : 'Creating account & Zalo code...'}
                  </span>
                </Stack>
              ) : isVi ? (
                'Đăng ký & Lấy mã xác thực Zalo'
              ) : (
                'Register & Get Zalo Verification Code'
              )}
            </Button>
          </Stack>
        </Box>
      )}

      <Divider sx={{ my: 2 }} />
      <Stack spacing={1} alignItems="center">
        <Typography
          variant="caption"
          color="text.secondary"
          sx={{ display: 'block', textAlign: 'center' }}
        >
          {isVi
            ? 'Mỗi số điện thoại Zalo tương ứng 1 tài khoản xưởng (tối đa 1 máy Windows + Web Local-First). Hỗ trợ nhanh qua Zalo 0377.472.967.'
            : 'Each Zalo phone maps to 1 workshop account (max 1 Windows PC + Local-First Web App). Fast support on Zalo 0377.472.967.'}{' '}
          <MuiLink
            component="button"
            type="button"
            variant="caption"
            onClick={() => setPrivacyOpen(true)}
            data-testid="saas-footer-privacy-link"
          >
            {isVi ? 'Chính sách bảo vệ dữ liệu cá nhân' : 'Privacy Policy'}
          </MuiLink>
        </Typography>
        {asDialog && onClose && (
          <Button
            size="small"
            color={requiresLocalWipeOnClose ? 'warning' : 'inherit'}
            onClick={() => {
              void onClose();
            }}
            disabled={loading}
            data-testid="saas-auth-close-btn"
          >
            {requiresLocalWipeOnClose
              ? isVi
                ? 'Đăng xuất hẳn & dùng thử Guest (Xóa dữ liệu cục bộ)'
                : 'Sign Out & Switch to Guest Mode (Clear Local Data)'
              : isVi
                ? 'Đóng — Tiếp tục dùng thử (Guest)'
                : 'Close — Continue in Guest Mode'}
          </Button>
        )}
      </Stack>
    </>
  );

  if (asDialog) {
    return (
      <>
        <Dialog
          open={open}
          onClose={loading ? undefined : () => void onClose?.()}
          maxWidth="sm"
          fullWidth
          fullScreen={isMobile}
          sx={{ zIndex: 1600 }}
          data-testid="saas-auth-gate"
        >
          <DialogContent
            sx={{
              p: isMobile ? 2 : { xs: 2.5, sm: 3.5 },
              pb: isMobile ? 'calc(24px + env(safe-area-inset-bottom, 0px))' : undefined,
            }}
          >
            {formCardContent}
          </DialogContent>
        </Dialog>
        <PrivacyPolicyDialog open={privacyOpen} onClose={() => setPrivacyOpen(false)} />
      </>
    );
  }

  return (
    <>
      <Box
        data-testid="saas-auth-gate"
        sx={{
          minHeight: '100vh',
          bgcolor: '#F5F7FA',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'center',
          py: 4,
        }}
      >
        <Container maxWidth="sm">
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1.5 }}>
            <LanguageToggle />
          </Box>
          <Paper
            elevation={3}
            sx={{
              p: { xs: 3, sm: 4 },
              borderRadius: 2,
              border: '1px solid #E2E8F0',
            }}
          >
            {formCardContent}
          </Paper>
        </Container>
      </Box>
      <PrivacyPolicyDialog open={privacyOpen} onClose={() => setPrivacyOpen(false)} />
    </>
  );
}
