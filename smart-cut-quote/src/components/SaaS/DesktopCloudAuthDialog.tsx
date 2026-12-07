import { useState } from 'react';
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
  Link as MuiLink,
  Paper,
  Stack,
  Tab,
  Tabs,
  TextField,
  Typography,
} from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import AppRegistrationIcon from '@mui/icons-material/AppRegistration';
import CloudDownloadIcon from '@mui/icons-material/CloudDownload';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import DownloadIcon from '@mui/icons-material/Download';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import { useI18n } from '../../i18n';
import { getDesktopCloudSyncManager } from '../../platform';
import type { LocalUserDataSummary } from '../../platform/tauri/DesktopCloudSyncManager';
import {
  CURRENT_PDPL_CONSENT_VERSION,
  type SaasAuthResponse,
} from '../../platform/web/saasApiClient';
import { backupDatabaseWithDialog } from '../../services/databaseBackupService';
import PrivacyPolicyDialog from '../Legal/PrivacyPolicyDialog';
import { ZaloQrSvg } from './ZaloQrSvg';

interface DesktopCloudAuthDialogProps {
  open: boolean;
  onClose: () => void;
  onConnected?: () => void;
}

export default function DesktopCloudAuthDialog({
  open,
  onClose,
  onConnected,
}: DesktopCloudAuthDialogProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';

  const [tab, setTab] = useState<'login' | 'register'>('login');
  const [loading, setLoading] = useState(false);
  const [directionBusy, setDirectionBusy] = useState<'pull_remote' | 'push_local' | 'backup' | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);

  const [pendingDirection, setPendingDirection] = useState<{
    auth: SaasAuthResponse;
    localSummary: LocalUserDataSummary;
  } | null>(null);
  const [pendingZaloAuth, setPendingZaloAuth] = useState<SaasAuthResponse | null>(null);
  const [zaloCopiedNotice, setZaloCopiedNotice] = useState(false);

  // Login fields
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register fields (Phone-only streamlined registration — no Email field)
  const [companyName, setCompanyName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [privacyOpen, setPrivacyOpen] = useState(false);

  const resetDialogState = () => {
    setError(null);
    setBackupNotice(null);
    setPendingDirection(null);
    setPendingZaloAuth(null);
    setZaloCopiedNotice(false);
    setLoginPassword('');
    setRegPassword('');
    setRegConfirmPassword('');
    setConsentAccepted(false);
  };

  const handleCloseSafe = () => {
    if (loading || directionBusy !== null) return;
    getDesktopCloudSyncManager()?.cancelPendingInitialChoice();
    resetDialogState();
    onClose();
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const identifier = loginEmail.trim();
    if (!identifier || !loginPassword) {
      setError(
        isVi
          ? 'Vui lòng nhập Số điện thoại (hoặc Email) và Mật khẩu.'
          : 'Please enter phone (or email) and password.',
      );
      return;
    }

    const mgr = getDesktopCloudSyncManager();
    if (!mgr) {
      setError('Trình quản lý đồng bộ đám mây trên Desktop chưa sẵn sàng.');
      return;
    }

    setLoading(true);
    try {
      const res = await mgr.loginDesktopAccount({ identifier, password: loginPassword });
      if (res.outcome === 'needs_initial_direction') {
        setPendingDirection({
          auth: res.auth,
          localSummary: res.localSummary,
        });
        return;
      }
      if (res.auth.license.status === 'PendingZalo') {
        setPendingZaloAuth(res.auth);
        onConnected?.();
        return;
      }
      resetDialogState();
      onConnected?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedCompany = companyName.trim();
    const trimmedPhone = regPhone.trim();

    if (!trimmedCompany) {
      setError(
        isVi ? 'Vui lòng nhập tên xưởng hoặc công ty.' : 'Please enter your workshop/company name.',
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
          ? 'Vui lòng tích ô đồng ý với Chính sách bảo vệ dữ liệu cá nhân trước khi đăng ký.'
          : 'Please check the consent box for the Personal Data Protection Policy before registering.',
      );
      return;
    }

    const mgr = getDesktopCloudSyncManager();
    if (!mgr) {
      setError('Trình quản lý tài khoản trên Desktop chưa sẵn sàng.');
      return;
    }

    setLoading(true);
    try {
      const res = await mgr.registerDesktopAccount({
        phone: trimmedPhone,
        password: regPassword,
        company_name: trimmedCompany,
        consent: {
          version: CURRENT_PDPL_CONSENT_VERSION,
          license_account: true,
        },
      });
      if (res.outcome === 'needs_initial_direction') {
        setPendingDirection({
          auth: res.auth,
          localSummary: res.localSummary,
        });
        return;
      }
      if (res.auth.license.status === 'PendingZalo') {
        setPendingZaloAuth(res.auth);
        onConnected?.();
        return;
      }
      resetDialogState();
      onConnected?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  const handleManualSafetyBackup = async () => {
    setError(null);
    setDirectionBusy('backup');
    try {
      const res = await backupDatabaseWithDialog();
      if (res) {
        setBackupNotice(
          isVi
            ? `Đã lưu thêm bản sao lưu thủ công tại: ${res.destinationPath}`
            : `Saved manual backup at: ${res.destinationPath}`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDirectionBusy(null);
    }
  };

  const handleChooseDirection = async (direction: 'pull_remote' | 'push_local') => {
    const mgr = getDesktopCloudSyncManager();
    if (!mgr) return;
    setError(null);
    setDirectionBusy(direction);
    try {
      await mgr.completeInitialSyncDirection(direction);
      resetDialogState();
      onConnected?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDirectionBusy(null);
    }
  };

  if (pendingZaloAuth) {
    const verifyCode = pendingZaloAuth.verification?.zalo_verify_code || 'SC-XXXX';
    const phoneDisplay =
      pendingZaloAuth.user.phone_display || pendingZaloAuth.user.phone || '';
    const templateMsg = `Kich hoat SmartCut Trai nghiem som - Ma: ${verifyCode} - SDT: ${phoneDisplay} - Xuong: ${pendingZaloAuth.user.company_name}`.trim();

    return (
      <Dialog
        open={open}
        onClose={handleCloseSafe}
        maxWidth="sm"
        fullWidth
        data-testid="desktop-cloud-pending-zalo-dialog"
      >
        <DialogTitle sx={{ fontWeight: 700 }}>
          {isVi
            ? 'Đã tạo tài khoản Đám mây — Chờ xác thực Zalo'
            : 'Cloud Account Created — Awaiting Zalo Verification'}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2} alignItems="center" textAlign="center">
            <Alert severity="info" sx={{ width: '100%', textAlign: 'left' }}>
              {isVi
                ? 'Phần mềm Windows Desktop của bạn vẫn tiếp tục dùng Offline 100% bình thường ngay lúc này! Nhắn mã dưới đây qua Zalo 0377.472.967 để kích hoạt đồng bộ Đám mây & Web SaaS 30 ngày.'
                : 'Your Windows Desktop app remains 100% usable offline right now! Send the code below via Zalo 0377.472.967 to activate Cloud Sync & Web SaaS.'}
            </Alert>
            <Box
              sx={{
                width: '100%',
                p: 2,
                borderRadius: 2,
                bgcolor: '#FFF8EB',
                border: '2px dashed #E87527',
              }}
            >
              <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 700 }}>
                {isVi ? 'MÃ XÁC THỰC XƯỞNG' : 'WORKSHOP VERIFICATION CODE'}
              </Typography>
              <Typography
                variant="h4"
                data-testid="desktop-pending-zalo-code"
                sx={{ fontFamily: 'ui-monospace, Consolas, monospace', fontWeight: 900, letterSpacing: 3 }}
              >
                {verifyCode}
              </Typography>
            </Box>
            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2} alignItems="center">
              <Box sx={{ p: 1, bgcolor: '#fff', borderRadius: 2, border: '1px solid #E2E8F0' }}>
                <ZaloQrSvg size={120} />
              </Box>
              <Stack spacing={1} textAlign="left">
                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                  Zalo: 0377.472.967
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {templateMsg}
                </Typography>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<ContentCopyIcon fontSize="small" />}
                  onClick={() => {
                    void navigator.clipboard?.writeText(templateMsg);
                    setZaloCopiedNotice(true);
                  }}
                >
                  {zaloCopiedNotice
                    ? isVi
                      ? 'Đã copy tin nhắn mẫu!'
                      : 'Copied!'
                    : isVi
                      ? 'Copy tin nhắn mẫu gửi Zalo'
                      : 'Copy Zalo Message'}
                </Button>
              </Stack>
            </Stack>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 1.5 }}>
          <Button variant="contained" onClick={handleCloseSafe}>
            {isVi ? 'Đóng & Tiếp tục dùng Desktop Offline' : 'Close & Continue Offline'}
          </Button>
        </DialogActions>
      </Dialog>
    );
  }

  if (pendingDirection) {
    const { auth, localSummary } = pendingDirection;
    const cloudWritable =
      auth.license.status === 'Active' || auth.license.status === 'Trial';
    const isPendingZalo = auth.license.status === 'PendingZalo';

    return (
      <Dialog
        open={open}
        onClose={directionBusy ? undefined : handleCloseSafe}
        maxWidth="sm"
        fullWidth
        data-testid="initial-cloud-sync-dialog"
      >
        <DialogTitle sx={{ fontWeight: 700 }}>
          {isVi
            ? 'Phát hiện bản sao Cloud cũ (Chế độ Local-First)'
            : 'Legacy Cloud Copy Detected (Local-First Mode)'}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2}>
            <Alert severity="warning">
              {isVi
                ? 'Cả máy tính này VÀ bản sao Cloud cũ từ phiên bản trước đều có dữ liệu. SmartCut hiện hoạt động 100% Local-First (không đẩy dữ liệu từ máy lên máy chủ). Hãy chọn giữ dữ liệu máy này hoặc tải bản sao Cloud cũ về máy:'
                : 'Both this PC and a legacy cloud snapshot from before Local-First migration contain data. SmartCut is now 100% Local-First (never uploads local PC data). Choose to keep local PC data or pull the legacy cloud copy:'}
            </Alert>

            <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
              <Paper variant="outlined" sx={{ p: 1.75, flex: 1 }}>
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
                  {isVi ? 'DỮ LIỆU TRÊN MÁY TÍNH NÀY' : 'LOCAL DESKTOP DATA'}
                </Typography>
                <Typography variant="subtitle1" sx={{ fontWeight: 700, mt: 0.5 }}>
                  {isVi
                    ? `${localSummary.quotesCount} báo giá • ${localSummary.customClientsCount} khách hàng`
                    : `${localSummary.quotesCount} quotes • ${localSummary.customClientsCount} clients`}
                </Typography>
                {localSummary.remnantsCount > 0 && (
                  <Typography variant="caption" color="text.secondary">
                    {isVi
                      ? `${localSummary.remnantsCount} tấm phôi đề-xê`
                      : `${localSummary.remnantsCount} remnant sheets`}
                  </Typography>
                )}
              </Paper>

              <Paper variant="outlined" sx={{ p: 1.75, flex: 1 }}>
                <Typography variant="caption" color="text.secondary" sx={{ fontWeight: 600 }}>
                  {isVi ? 'DỮ LIỆU TRÊN ĐÁM MÂY' : 'CLOUD WORKSPACE'}
                </Typography>
                <Typography variant="subtitle1" sx={{ fontWeight: 700, mt: 0.5 }}>
                  {auth.user.company_name}
                </Typography>
                <Stack direction="row" spacing={0.75} sx={{ mt: 0.5, flexWrap: 'wrap' }}>
                  <Chip
                    size="small"
                    color="primary"
                    variant="outlined"
                    label={
                      isVi
                        ? `Phiên bản #${auth.workspace.db_revision}`
                        : `Revision #${auth.workspace.db_revision}`
                    }
                  />
                  <Chip
                    size="small"
                    color={cloudWritable ? 'success' : 'default'}
                    label={auth.license.status}
                  />
                </Stack>
              </Paper>
            </Stack>

            <Alert severity="info" icon={<ShieldOutlinedIcon fontSize="small" />}>
              {isVi
                ? 'Bảo vệ an toàn 100%: Nếu bạn chọn tải bản sao Cloud cũ về máy, SmartCut tự động tạo 1 bản sao lưu dự phòng (.pre_cloud_sync_*.bak) của dữ liệu hiện tại trước khi ghi đè.'
                : '100% Safe: If you pull the legacy cloud copy, SmartCut automatically saves a local safety backup (.pre_cloud_sync_*.bak) first.'}
            </Alert>

            {!cloudWritable && (
              <Alert severity="warning">
                {isPendingZalo
                  ? isVi
                    ? `Tài khoản này đang chờ duyệt xác thực Zalo 0377.472.967${auth.verification?.zalo_verify_code ? ` (Mã: ${auth.verification.zalo_verify_code})` : ''}.`
                    : 'This account is awaiting Zalo 0377.472.967 approval.'
                  : isVi
                    ? 'Tài khoản đã hết hạn (chế độ chỉ xem), nhưng bạn vẫn có thể giữ dữ liệu trên máy hoặc tải bản sao Cloud cũ về máy.'
                    : 'This account is expired (read-only), but you can still keep local PC data or download the legacy cloud copy.'}
              </Alert>
            )}

            {backupNotice && <Alert severity="success">{backupNotice}</Alert>}
            {error && <Alert severity="error">{error}</Alert>}

            <Button
              variant="outlined"
              size="small"
              startIcon={<DownloadIcon />}
              onClick={handleManualSafetyBackup}
              disabled={directionBusy !== null}
              data-testid="initial-sync-manual-backup"
            >
              {isVi
                ? 'Lưu thêm 1 bản sao lưu .db ra thư mục tự chọn (tùy chọn)'
                : 'Export an extra .db backup to a custom folder (optional)'}
            </Button>
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2, flexWrap: 'wrap', gap: 1 }}>
          <Button
            onClick={handleCloseSafe}
            color="inherit"
            disabled={directionBusy !== null}
            data-testid="initial-sync-cancel"
          >
            {isVi ? 'Hủy (Giữ Offline)' : 'Cancel (Stay Offline)'}
          </Button>
          <Button
            variant="outlined"
            color="primary"
            startIcon={
              directionBusy === 'pull_remote' ? (
                <CircularProgress size={16} />
              ) : (
                <CloudDownloadIcon />
              )
            }
            onClick={() => void handleChooseDirection('pull_remote')}
            disabled={directionBusy !== null}
            data-testid="initial-sync-pull-remote"
          >
            {isVi ? 'Tải dữ liệu Đám mây về máy' : 'Pull Cloud Data to This PC'}
          </Button>
          <Button
            variant="contained"
            color="warning"
            startIcon={
              directionBusy === 'push_local' ? (
                <CircularProgress size={16} color="inherit" />
              ) : (
                <CloudUploadIcon />
              )
            }
            onClick={() => void handleChooseDirection('push_local')}
            disabled={directionBusy !== null}
            data-testid="initial-sync-push-local"
          >
            {isVi ? 'Giữ nguyên dữ liệu trên máy này' : 'Keep Local PC Data'}
          </Button>
        </DialogActions>
      </Dialog>
    );
  }

  return (
    <>
    <Dialog
      open={open}
      onClose={loading ? undefined : handleCloseSafe}
      maxWidth="sm"
      fullWidth
      data-testid="desktop-cloud-auth-dialog"
    >
      <DialogTitle sx={{ fontWeight: 700 }}>
        {isVi
          ? 'Tài khoản Xưởng & Quản lý Bản quyền (Local-First)'
          : 'Workshop Account & License (Local-First)'}
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Alert severity="info">
            {isVi
              ? '100% báo giá, danh sách khách hàng và bản vẽ CAD luôn được lưu cục bộ trên máy tính Windows này (không đẩy lên máy chủ SmartCut). Đăng nhập tài khoản để quản lý bản quyền hoặc tải về bản sao cũ nếu trước đây bạn từng dùng đồng bộ đám mây.'
              : '100% of quotes, clients, and CAD files always stay locally on this Windows PC (never uploaded to SmartCut servers). Sign in to manage your license or retrieve a legacy cloud backup if you used cloud sync previously.'}
          </Alert>

          <Tabs
            value={tab}
            onChange={(_e, next) => {
              setTab(next);
              setError(null);
            }}
            variant="fullWidth"
            sx={{ borderBottom: 1, borderColor: 'divider' }}
          >
            <Tab
              value="login"
              data-testid="desktop-cloud-tab-login"
              icon={<LockOutlinedIcon fontSize="small" />}
              iconPosition="start"
              label={isVi ? 'Đăng nhập Xưởng' : 'Sign In'}
            />
            <Tab
              value="register"
              data-testid="desktop-cloud-tab-register"
              icon={<AppRegistrationIcon fontSize="small" />}
              iconPosition="start"
              label={isVi ? 'Tạo Tài khoản Đám mây' : 'Create Cloud Account'}
            />
          </Tabs>

          {error && (
            <Alert severity="error" data-testid="desktop-cloud-auth-error">
              {error}
            </Alert>
          )}

          {tab === 'login' ? (
            <Box component="form" onSubmit={handleLogin} noValidate>
              <Stack spacing={2}>
                <TextField
                  required
                  fullWidth
                  size="small"
                  type="text"
                  label={isVi ? 'Số điện thoại hoặc Email' : 'Phone Number or Email'}
                  placeholder={isVi ? '0912345678 hoặc email@xuong.vn' : '0912345678 or email@workshop.vn'}
                  autoComplete="username"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  disabled={loading}
                  slotProps={{ htmlInput: { 'data-testid': 'desktop-cloud-login-email' } }}
                />
                <TextField
                  required
                  fullWidth
                  size="small"
                  type="password"
                  label={isVi ? 'Mật khẩu' : 'Password'}
                  autoComplete="current-password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  disabled={loading}
                  slotProps={{ htmlInput: { 'data-testid': 'desktop-cloud-login-password' } }}
                />
                <Button
                  type="submit"
                  variant="contained"
                  fullWidth
                  disabled={loading}
                  data-testid="desktop-cloud-login-submit"
                  sx={{ py: 1.1, fontWeight: 600 }}
                >
                  {loading ? (
                    <Stack direction="row" spacing={1} alignItems="center">
                      <CircularProgress size={18} color="inherit" />
                      <span>
                        {isVi ? 'Đang kết nối & kiểm tra dữ liệu...' : 'Connecting & checking data...'}
                      </span>
                    </Stack>
                  ) : isVi ? (
                    'Kết nối & Đồng bộ Đám mây'
                  ) : (
                    'Connect & Sync Workspace'
                  )}
                </Button>
              </Stack>
            </Box>
          ) : (
            <Box component="form" onSubmit={handleRegister} noValidate>
              <Stack spacing={1.5}>
                <TextField
                  required
                  fullWidth
                  size="small"
                  label={isVi ? 'Tên xưởng / Công ty' : 'Workshop / Company Name'}
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  disabled={loading}
                  slotProps={{ htmlInput: { 'data-testid': 'desktop-cloud-reg-company' } }}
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
                  slotProps={{ htmlInput: { 'data-testid': 'desktop-cloud-reg-phone' } }}
                />
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                  <TextField
                    required
                    fullWidth
                    size="small"
                    type="password"
                    label={isVi ? 'Mật khẩu (>= 8 ký tự)' : 'Password (min 8 chars)'}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    disabled={loading}
                    slotProps={{ htmlInput: { 'data-testid': 'desktop-cloud-reg-password' } }}
                  />
                  <TextField
                    required
                    fullWidth
                    size="small"
                    type="password"
                    label={isVi ? 'Xác nhận mật khẩu' : 'Confirm Password'}
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    disabled={loading}
                    slotProps={{
                      htmlInput: { 'data-testid': 'desktop-cloud-reg-confirm-password' },
                    }}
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
                      sx={{ pt: 0.25 }}
                      inputProps={{ 'data-testid': 'desktop-reg-consent-checkbox' } as React.InputHTMLAttributes<HTMLInputElement>}
                    />
                  }
                  label={
                    <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.45 }}>
                      {isVi ? (
                        <>
                          Tôi đồng ý cho SmartCut lưu trữ <strong>Tên xưởng</strong> và{' '}
                          <strong>SĐT Zalo</strong> chỉ để quản lý tài khoản &amp; bản quyền theo{' '}
                          <MuiLink
                            component="button"
                            type="button"
                            variant="caption"
                            onClick={() => setPrivacyOpen(true)}
                            sx={{ fontWeight: 600, verticalAlign: 'baseline' }}
                          >
                            Chính sách bảo vệ dữ liệu cá nhân
                          </MuiLink>
                          .
                        </>
                      ) : (
                        <>
                          I consent to SmartCut storing my <strong>Workshop Name</strong> and{' '}
                          <strong>Zalo Phone</strong> solely for account &amp; licensing under the{' '}
                          <MuiLink
                            component="button"
                            type="button"
                            variant="caption"
                            onClick={() => setPrivacyOpen(true)}
                            sx={{ fontWeight: 600, verticalAlign: 'baseline' }}
                          >
                            Personal Data Protection Policy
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
                  fullWidth
                  disabled={loading || !consentAccepted}
                  data-testid="desktop-cloud-reg-submit"
                  sx={{ py: 1.1, fontWeight: 600 }}
                >
                  {loading ? (
                    <Stack direction="row" spacing={1} alignItems="center">
                      <CircularProgress size={18} color="inherit" />
                      <span>
                        {isVi ? 'Đang tạo tài khoản...' : 'Creating account...'}
                      </span>
                    </Stack>
                  ) : isVi ? (
                    'Đăng ký tài khoản Xưởng (Giữ dữ liệu Offline)'
                  ) : (
                    'Register Workshop Account (Keep Local Data)'
                  )}
                </Button>
              </Stack>
            </Box>
          )}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 1.5 }}>
        <Button onClick={handleCloseSafe} disabled={loading}>
          {isVi ? 'Đóng (Tiếp tục dùng Offline)' : 'Close (Continue Offline)'}
        </Button>
      </DialogActions>
    </Dialog>
    <PrivacyPolicyDialog open={privacyOpen} onClose={() => setPrivacyOpen(false)} />
    </>
  );
}
