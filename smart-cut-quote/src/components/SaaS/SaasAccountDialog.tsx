import { useEffect, useState } from 'react';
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
  Divider,
  FormControlLabel,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import LogoutIcon from '@mui/icons-material/Logout';
import LinkOffIcon from '@mui/icons-material/LinkOff';
import VpnKeyIcon from '@mui/icons-material/VpnKey';
import RefreshIcon from '@mui/icons-material/Refresh';
import DownloadIcon from '@mui/icons-material/Download';
import LockResetIcon from '@mui/icons-material/LockReset';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import CloudDownloadOutlinedIcon from '@mui/icons-material/CloudDownloadOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DataObjectIcon from '@mui/icons-material/DataObject';
import PolicyOutlinedIcon from '@mui/icons-material/PolicyOutlined';
import CleaningServicesOutlinedIcon from '@mui/icons-material/CleaningServicesOutlined';
import { useI18n } from '../../i18n';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import {
  getAppPlatform,
  getDesktopCloudSyncManager,
  getWebCloudSyncManager,
  isWebPlatform,
} from '../../platform';
import {
  loadStoredSaasSession,
  saasChangePassword,
  saasDeleteAccount,
  saasExportAccountData,
  saasLinkLicense,
  saasUpdateAccountProfile,
  saveStoredSaasSession,
  subscribeSaasSession,
  type StoredSaasSession,
} from '../../platform/web/saasApiClient';
import type { CloudSyncState } from '../../platform/web/CloudSyncManager';
import {
  activateLicense,
  deactivateLicense,
  recheckLicense,
  type LicenseState,
} from '../../services/licenseService';
import { backupDatabaseWithDialog, formatBytes } from '../../services/databaseBackupService';
import {
  getMsUntilNextVietnamMidnight,
  resolveDisplayDailyUsage,
  resolveDisplayStepDailyUsage,
} from '../../services/webTrialUsageService';
import {
  isWebGuestRestricted,
  openWebAuthModal,
  useWebGuestMode,
} from '../../services/webGuestMode';
import PrivacyPolicyDialog from '../Legal/PrivacyPolicyDialog';
import { ackAccountNotification, executeNotificationCta } from './AccountNotifications';

interface SaasAccountDialogProps {
  open: boolean;
  onClose: () => void;
  syncState: CloudSyncState;
  onLicenseStateUpdated: (state: LicenseState) => void;
  session?: StoredSaasSession | null;
}

export default function SaasAccountDialog({
  open,
  onClose,
  syncState,
  onLicenseStateUpdated,
  session: sessionProp,
}: SaasAccountDialogProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const webMode = isWebPlatform();
  const { isMobile } = useResponsiveLayout();
  const guestRestricted = useWebGuestMode() !== 'none';
  const [localSession, setLocalSession] = useState<StoredSaasSession | null>(() =>
    sessionProp !== undefined ? sessionProp : loadStoredSaasSession(),
  );
  const session = sessionProp !== undefined ? sessionProp : localSession ?? loadStoredSaasSession();

  useEffect(() => {
    if (sessionProp !== undefined) {
      return;
    }
    setLocalSession(loadStoredSaasSession());
    return subscribeSaasSession((next) => {
      setLocalSession(next);
    });
  }, [sessionProp]);

  const [licenseKeyInput, setLicenseKeyInput] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [midnightTick, setMidnightTick] = useState(0);

  // PDPL Right to Rectification: inline profile editing
  const [editingProfile, setEditingProfile] = useState(false);
  const [editCompanyName, setEditCompanyName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');

  // PDPL Right to Erasure: permanent server account deletion
  const [deletePanelOpen, setDeletePanelOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirmed, setDeleteConfirmed] = useState(false);

  // Explicit shared-PC local wipe confirmation
  const [wipeLocalConfirmOpen, setWipeLocalConfirmOpen] = useState(false);

  // Privacy Policy modal
  const [privacyOpen, setPrivacyOpen] = useState(false);

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const isTrialWithQuota =
    Boolean(session) &&
    webMode &&
    session?.me.license.status === 'Trial' &&
    !Boolean(session?.me.daily_usage?.unlimited);

  useEffect(() => {
    if (!open || !isTrialWithQuota) {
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
  }, [open, isTrialWithQuota, session, midnightTick]);

  if (!session) {
    return null;
  }

  const startEditProfile = () => {
    setEditCompanyName(session.me.user.company_name || '');
    setEditPhone(session.me.user.phone_display || session.me.user.phone || '');
    setEditEmail(session.me.user.email || '');
    setEditingProfile(true);
    setError(null);
    setSuccess(null);
  };

  const handleSaveProfile = async () => {
    setError(null);
    setSuccess(null);
    const trimmedCompany = editCompanyName.trim();
    if (!trimmedCompany) {
      setError(isVi ? 'Tên xưởng không được để trống.' : 'Workshop name is required.');
      return;
    }
    setBusy('edit_profile');
    try {
      const updatedMe = await saasUpdateAccountProfile(session.accessToken, {
        company_name: trimmedCompany,
        ...(editPhone.trim() ? { phone: editPhone.trim() } : {}),
        email: editEmail.trim() || null,
      });
      saveStoredSaasSession({
        accessToken: session.accessToken,
        me: updatedMe,
        fetchedAtMs: Date.now(),
      });
      setEditingProfile(false);
      setSuccess(
        isVi
          ? 'Đã cập nhật thông tin tài khoản thành công!'
          : 'Account profile updated successfully!',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleExportAccountJson = async () => {
    setError(null);
    setSuccess(null);
    setBusy('export_account');
    try {
      const data = await saasExportAccountData(session.accessToken);
      const stamp = new Date().toISOString().slice(0, 10);
      await getAppPlatform().dialogs.saveTextOutput({
        defaultFileName: `SmartCut_Account_Data_${stamp}.json`,
        content: JSON.stringify(data, null, 2),
        mimeType: 'application/json;charset=utf-8',
        filters: [{ name: 'JSON Data', extensions: ['json'] }],
      });
      setSuccess(
        isVi
          ? 'Đã tải về toàn bộ dữ liệu tài khoản & lịch sử đồng ý (.json).'
          : 'Exported all server-held account & consent data (.json).',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handlePullLegacyCloud = async () => {
    setError(null);
    setSuccess(null);
    setBusy('pull_legacy');
    try {
      if (webMode) {
        const res = await getWebCloudSyncManager()?.pullLegacyCloudCopy();
        setSuccess(
          isVi
            ? `Đã tải xong bản sao cũ từ máy chủ về máy (Rev #${res?.revision ?? 0}, ${res?.filesRestored ?? 0} file CAD). Bạn có thể xóa bản sao trên máy chủ ngay bên dưới.`
            : `Downloaded legacy cloud copy (Rev #${res?.revision ?? 0}, ${res?.filesRestored ?? 0} CAD files). You can now delete the server copy below.`,
        );
      } else {
        const res = await getDesktopCloudSyncManager()?.pullLegacyCloudCopy();
        setSuccess(
          isVi
            ? `Đã tải xong bản sao cũ về máy tính (Rev #${res?.revision ?? 0}). Bản dự phòng trước đó đã được tự lưu an toàn.`
            : `Downloaded legacy cloud copy to this PC (Rev #${res?.revision ?? 0}).`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteLegacyCloud = async () => {
    setError(null);
    setSuccess(null);
    setBusy('delete_legacy');
    try {
      const res = webMode
        ? await getWebCloudSyncManager()?.deleteLegacyCloudCopy()
        : await getDesktopCloudSyncManager()?.deleteLegacyCloudCopy();
      setSuccess(
        isVi
          ? `Đã xóa vĩnh viễn bản sao dữ liệu cũ & ${res?.deletedFiles ?? 0} file CAD trên máy chủ SmartCut. Dữ liệu trên thiết bị này vẫn được giữ nguyên 100%.`
          : `Permanently deleted legacy server snapshot & ${res?.deletedFiles ?? 0} CAD files. Your local device data remains 100% intact.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleDeleteAccount = async () => {
    setError(null);
    setSuccess(null);
    if (!deletePassword) {
      setError(isVi ? 'Vui lòng nhập mật khẩu hiện tại để xác nhận.' : 'Please enter your current password.');
      return;
    }
    if (!deleteConfirmed) {
      setError(
        isVi
          ? 'Vui lòng tích ô xác nhận xóa vĩnh viễn tài khoản.'
          : 'Please check the confirmation box to permanently delete your account.',
      );
      return;
    }
    setBusy('delete_account');
    try {
      await saasDeleteAccount(session.accessToken, {
        password: deletePassword,
        confirm_delete: true,
      });
      if (webMode) {
        const nextState = await deactivateLicense();
        onLicenseStateUpdated(nextState);
      } else {
        await getDesktopCloudSyncManager()?.disconnectCloudKeepLocal();
      }
      setDeletePanelOpen(false);
      setDeletePassword('');
      setDeleteConfirmed(false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleWipeLocalBrowserData = async () => {
    setError(null);
    setSuccess(null);
    setBusy('wipe_local');
    try {
      await getWebCloudSyncManager()?.wipeLocalBrowserDataConfirmed();
      setWipeLocalConfirmOpen(false);
      setSuccess(
        isVi
          ? 'Đã xóa sạch dữ liệu báo giá & file CAD cục bộ trên trình duyệt này.'
          : 'Cleared all local workshop quotes & CAD files from this browser.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleLinkLicense = async () => {
    const trimmed = licenseKeyInput.trim();
    if (!trimmed) {
      setError(isVi ? 'Vui lòng nhập mã bản quyền (SCQ-...).' : 'Please enter a license key.');
      return;
    }
    setError(null);
    setSuccess(null);
    setBusy('link');
    try {
      if (webMode) {
        const nextState = await activateLicense(trimmed);
        onLicenseStateUpdated(nextState);
      } else {
        const updatedMe = await saasLinkLicense(session.accessToken, trimmed);
        saveStoredSaasSession({
          accessToken: session.accessToken,
          me: updatedMe,
          fetchedAtMs: Date.now(),
        });
        await getDesktopCloudSyncManager()?.reconcileWithMe(session.accessToken, updatedMe);
      }
      setLicenseKeyInput('');
      setSuccess(
        isVi
          ? 'Đã liên kết mã bản quyền thành công!'
          : 'License key linked successfully!',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleRecheck = async () => {
    setError(null);
    setSuccess(null);
    setBusy('recheck');
    try {
      if (webMode) {
        const nextState = await recheckLicense();
        onLicenseStateUpdated(nextState);
      } else {
        await getDesktopCloudSyncManager()?.reconcileNow();
      }
      setSuccess(
        isVi
          ? 'Đã cập nhật trạng thái bản quyền mới nhất từ máy chủ.'
          : 'Refreshed latest license status from server.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleChangePassword = async () => {
    setError(null);
    setSuccess(null);
    if (!currentPassword || !newPassword) {
      setError(
        isVi
          ? 'Vui lòng nhập mật khẩu hiện tại và mật khẩu mới.'
          : 'Please enter current and new password.',
      );
      return;
    }
    if (newPassword.length < 8) {
      setError(
        isVi
          ? 'Mật khẩu mới phải có ít nhất 8 ký tự.'
          : 'New password must be at least 8 characters.',
      );
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError(
        isVi
          ? 'Xác nhận mật khẩu mới không khớp.'
          : 'New password confirmation does not match.',
      );
      return;
    }

    setBusy('password');
    try {
      const res = await saasChangePassword(session.accessToken, {
        current_password: currentPassword,
        new_password: newPassword,
      });
      const latestSession = loadStoredSaasSession();
      const latestMe = latestSession?.me ?? session.me;
      saveStoredSaasSession({
        accessToken: res.access_token,
        me: latestMe,
        fetchedAtMs: latestSession?.fetchedAtMs ?? session.fetchedAtMs,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setSuccess(
        isVi
          ? 'Đã đổi mật khẩu thành công và đăng xuất các thiết bị cũ khác.'
          : 'Password changed and other sessions invalidated.',
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleDownloadBackup = async () => {
    if (isWebGuestRestricted()) {
      onClose();
      openWebAuthModal({ reason: 'pending_zalo_badge' });
      return;
    }
    setError(null);
    setBusy('backup');
    try {
      const res = await backupDatabaseWithDialog();
      if (res) {
        setSuccess(
          isVi
            ? `Đã tải gói sao lưu xưởng (${formatBytes(res.sizeBytes)}) thành công!`
            : `Workshop backup downloaded (${formatBytes(res.sizeBytes)})!`,
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(null);
    }
  };

  const handleLogout = async () => {
    setError(null);
    setBusy('logout');
    try {
      if (webMode) {
        const nextState = await deactivateLicense();
        onLicenseStateUpdated(nextState);
      } else {
        await getDesktopCloudSyncManager()?.disconnectCloudKeepLocal();
      }
      onClose();
    } finally {
      setBusy(null);
    }
  };

  const lic = session.me.license;
  const displayUsage = resolveDisplayDailyUsage(session);
  const stepUsage = resolveDisplayStepDailyUsage(session);
  const notifications = session.me.notifications ?? [];
  const isEarlyAccess = (lic.plan || '').toLowerCase() === 'early_access';
  const planChipLabel =
    isEarlyAccess && lic.status === 'Active'
      ? isVi
        ? 'Miễn phí trải nghiệm sớm - Đầy đủ tính năng'
        : 'Free Early Access — Full Features'
      : `${lic.status} • ${lic.plan}`;
  const hasLegacyCloudCopy = Boolean(
    syncState.hasLegacyCloudCopy ||
      session.me.workspace.has_legacy_cloud_copy ||
      session.me.workspace.db_revision > 0 ||
      syncState.storageUsedBytes > 0,
  );
  const legacyBytes = Math.max(syncState.storageUsedBytes, session.me.workspace.storage_used_bytes);

  return (
    <>
      <Dialog
        open={open}
        onClose={busy ? undefined : onClose}
        maxWidth="sm"
        fullWidth
        fullScreen={isMobile}
        data-testid="saas-account-dialog"
      >
        <DialogTitle sx={{ fontWeight: 700 }}>
          {isVi
            ? 'Tài khoản Xưởng, Bản quyền & Quyền Dữ liệu'
            : 'Workshop Account, License & Data Rights'}
        </DialogTitle>
        <DialogContent dividers>
          <Stack spacing={2.5}>
            {error && <Alert severity="error">{error}</Alert>}
            {success && <Alert severity="success">{success}</Alert>}

            {!webMode && lic.status === 'PendingZalo' && (
              <Alert severity="warning" data-testid="desktop-cloud-pending-zalo-info">
                {isVi ? (
                  <>
                    Tài khoản đang chờ xác thực Zalo <strong>0377.472.967</strong>
                    {session.me.verification?.zalo_verify_code ? (
                      <>
                        {' '}
                        (Mã xưởng: <strong>{session.me.verification.zalo_verify_code}</strong>)
                      </>
                    ) : null}
                    . Bản Windows Desktop vẫn hoạt động Offline 100% bình thường.
                  </>
                ) : (
                  <>
                    Account is waiting for Zalo <strong>0377.472.967</strong> verification
                    {session.me.verification?.zalo_verify_code ? (
                      <>
                        {' '}
                        (Code: <strong>{session.me.verification.zalo_verify_code}</strong>)
                      </>
                    ) : null}
                    . Local Windows Desktop remains 100% active offline.
                  </>
                )}
              </Alert>
            )}

            {notifications.length > 0 && (
              <Stack spacing={1.25} data-testid="saas-account-notifications-list">
                <Typography variant="subtitle2" color="primary.main" sx={{ fontWeight: 700 }}>
                  {isVi ? 'Thông báo dành cho xưởng' : 'Notices for Your Workshop'}
                </Typography>
                {notifications.map((notif) => (
                  <Alert
                    key={notif.id}
                    severity={
                      notif.severity === 'warning'
                        ? 'warning'
                        : notif.severity === 'offer'
                          ? 'success'
                          : 'info'
                    }
                    onClose={
                      notif.dismissible
                        ? () => ackAccountNotification(session, notif.id, 'dismissed')
                        : undefined
                    }
                    action={
                      notif.cta_label && notif.cta_url ? (
                        <Button
                          size="small"
                          variant="contained"
                          color={notif.severity === 'warning' ? 'warning' : 'primary'}
                          onClick={() => executeNotificationCta(notif, session)}
                          sx={{ textTransform: 'none', fontWeight: 700, whiteSpace: 'nowrap' }}
                        >
                          {notif.cta_label}
                        </Button>
                      ) : undefined
                    }
                  >
                    <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                      {notif.title}
                    </Typography>
                    <Typography variant="body2" sx={{ whiteSpace: 'pre-line', mt: 0.25 }}>
                      {notif.body}
                    </Typography>
                  </Alert>
                ))}
              </Stack>
            )}

            {/* Workshop Account Info + Inline PDPL Rectification */}
            <Box>
              <Stack direction="row" justifyContent="space-between" alignItems="center">
                <Typography variant="subtitle2" color="text.secondary">
                  {isVi ? 'Thông tin tài khoản xưởng' : 'Workshop Account'}
                </Typography>
                {!editingProfile && (
                  <Button
                    size="small"
                    startIcon={<EditOutlinedIcon fontSize="small" />}
                    onClick={startEditProfile}
                    disabled={busy !== null}
                    data-testid="saas-edit-profile-btn"
                  >
                    {isVi ? 'Sửa thông tin' : 'Edit Profile'}
                  </Button>
                )}
              </Stack>

              {editingProfile ? (
                <Stack spacing={1.25} sx={{ mt: 1 }}>
                  <TextField
                    size="small"
                    fullWidth
                    label={isVi ? 'Tên xưởng / Công ty' : 'Workshop / Company Name'}
                    value={editCompanyName}
                    onChange={(e) => setEditCompanyName(e.target.value)}
                    disabled={busy !== null}
                    slotProps={{ htmlInput: { 'data-testid': 'saas-edit-company-input' } }}
                  />
                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25}>
                    <TextField
                      size="small"
                      fullWidth
                      label={isVi ? 'Số điện thoại (Zalo)' : 'Phone (Zalo)'}
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      disabled={busy !== null}
                      slotProps={{ htmlInput: { 'data-testid': 'saas-edit-phone-input' } }}
                    />
                    <TextField
                      size="small"
                      fullWidth
                      label={isVi ? 'Email (tùy chọn)' : 'Email (optional)'}
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      disabled={busy !== null}
                      slotProps={{ htmlInput: { 'data-testid': 'saas-edit-email-input' } }}
                    />
                  </Stack>
                  <Stack direction="row" spacing={1}>
                    <Button
                      size="small"
                      variant="contained"
                      onClick={handleSaveProfile}
                      disabled={busy !== null}
                      data-testid="saas-save-profile-btn"
                    >
                      {busy === 'edit_profile'
                        ? isVi
                          ? 'Đang lưu...'
                          : 'Saving...'
                        : isVi
                          ? 'Lưu thay đổi'
                          : 'Save Changes'}
                    </Button>
                    <Button
                      size="small"
                      onClick={() => setEditingProfile(false)}
                      disabled={busy !== null}
                    >
                      {isVi ? 'Hủy' : 'Cancel'}
                    </Button>
                  </Stack>
                </Stack>
              ) : (
                <>
                  <Typography variant="h6" sx={{ fontWeight: 600 }}>
                    {session.me.user.company_name}
                  </Typography>
                  <Typography variant="body2" color="text.secondary">
                    {[session.me.user.phone_display || session.me.user.phone, session.me.user.email]
                      .filter(Boolean)
                      .join(' • ')}
                  </Typography>
                </>
              )}

              {webMode &&
                session.me.daily_usage &&
                !displayUsage.unlimited &&
                lic.status === 'Trial' && (
                  <Typography
                    variant="caption"
                    color="warning.main"
                    data-testid="saas-account-daily-usage"
                    sx={{ display: 'block', mt: 0.5, fontWeight: 600 }}
                  >
                    {isVi
                      ? `Hôm nay (${displayUsage.dateVn}): Báo giá ${displayUsage.quotesUsed}/${displayUsage.quotesLimit} • MiniCAD ${displayUsage.minicadUsed}/${displayUsage.minicadLimit} • STEP 3D ${stepUsage.stepImportsUsed}/${stepUsage.stepImportsLimit}`
                      : `Today (${displayUsage.dateVn}): Quotes ${displayUsage.quotesUsed}/${displayUsage.quotesLimit} • MiniCAD ${displayUsage.minicadUsed}/${displayUsage.minicadLimit} • 3D STEP ${stepUsage.stepImportsUsed}/${stepUsage.stepImportsLimit}`}
                  </Typography>
                )}

              <Stack
                direction="row"
                spacing={1}
                useFlexGap
                alignItems="center"
                sx={{ mt: 1.5, flexWrap: 'wrap' }}
              >
                <Chip
                  size="small"
                  color={
                    lic.status === 'Active'
                      ? 'success'
                      : lic.status === 'Trial' || lic.status === 'PendingZalo'
                        ? 'warning'
                        : 'error'
                  }
                  label={planChipLabel}
                />
                <Chip size="small" variant="outlined" label={lic.key} />
                <Chip
                  size="small"
                  color="success"
                  variant="outlined"
                  icon={<ShieldOutlinedIcon fontSize="small" />}
                  label={isVi ? 'Lưu cục bộ (Local-First)' : 'Local-First Storage'}
                />
              </Stack>

              {/* Local-First Storage Guarantee */}
              <Alert
                severity="success"
                icon={<ShieldOutlinedIcon fontSize="small" />}
                sx={{ mt: 1.75 }}
                data-testid="local-first-storage-info"
              >
                <Typography variant="body2" sx={{ fontWeight: 600 }}>
                  {isVi
                    ? '100% báo giá, danh sách khách hàng & bản vẽ CAD chỉ lưu trên thiết bị này.'
                    : '100% of quotes, clients & CAD files stay strictly on this device.'}
                </Typography>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.25 }}>
                  {isVi
                    ? 'SmartCut không đẩy dữ liệu xưởng lên máy chủ (tuân thủ Luật Bảo vệ Dữ liệu Cá nhân 91/2025). Hãy tải gói sao lưu .smartcut.zip định kỳ để dự phòng hoặc chuyển sang máy tính khác.'
                    : 'SmartCut does not upload workshop data to servers. Export a `.smartcut.zip` backup periodically to safeguard or transfer data to another PC.'}
                </Typography>
              </Alert>

              {/* Legacy Cloud Copy Migration Box (only if account had pre-migration snapshot on server) */}
              {hasLegacyCloudCopy && (
                <Alert
                  severity="warning"
                  sx={{ mt: 1.5 }}
                  data-testid="legacy-cloud-copy-alert"
                >
                  <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                    {isVi
                      ? `Phát hiện bản sao dữ liệu cũ trên máy chủ (${formatBytes(legacyBytes)})`
                      : `Legacy cloud copy found on server (${formatBytes(legacyBytes)})`}
                  </Typography>
                  <Typography variant="caption" sx={{ display: 'block', mt: 0.25, mb: 1 }}>
                    {isVi
                      ? 'Đây là bản sao lưu từ trước khi SmartCut chuyển sang chế độ Local-First. Bạn có thể tải về máy để giữ lại, sau đó bấm xóa vĩnh viễn bản sao trên máy chủ SmartCut.'
                      : 'This snapshot predates the Local-First transition. Download it to your device if needed, then permanently delete the server copy.'}
                  </Typography>
                  <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }} useFlexGap>
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={
                        busy === 'pull_legacy' ? (
                          <CircularProgress size={14} />
                        ) : (
                          <CloudDownloadOutlinedIcon fontSize="small" />
                        )
                      }
                      onClick={handlePullLegacyCloud}
                      disabled={busy !== null}
                      data-testid="saas-pull-legacy-cloud-btn"
                    >
                      {isVi ? 'Tải bản sao cũ về máy' : 'Download Legacy Copy'}
                    </Button>
                    <Button
                      size="small"
                      color="error"
                      variant="contained"
                      startIcon={
                        busy === 'delete_legacy' ? (
                          <CircularProgress size={14} color="inherit" />
                        ) : (
                          <DeleteOutlineIcon fontSize="small" />
                        )
                      }
                      onClick={handleDeleteLegacyCloud}
                      disabled={busy !== null}
                      data-testid="saas-delete-legacy-cloud-btn"
                    >
                      {isVi ? 'Xóa vĩnh viễn bản sao trên máy chủ' : 'Delete Server Copy'}
                    </Button>
                  </Stack>
                </Alert>
              )}
            </Box>

            <Divider />

            {/* Link Existing License Key */}
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
                {isVi
                  ? 'Liên kết mã bản quyền đã mua (SCQ-...)'
                  : 'Link Purchased License Key (SCQ-...)'}
              </Typography>
              <Box
                sx={{
                  display: 'flex',
                  flexDirection: { xs: 'column', sm: 'row' },
                  flexWrap: 'wrap',
                  gap: 1,
                  alignItems: { xs: 'stretch', sm: 'center' },
                }}
              >
                <TextField
                  size="small"
                  placeholder="SCQ-XXXX-XXXX-XXXX-XXXX"
                  value={licenseKeyInput}
                  onChange={(e) => setLicenseKeyInput(e.target.value)}
                  disabled={busy !== null}
                  sx={{ flex: { xs: '1 1 auto', sm: '1 1 220px' }, minWidth: 0 }}
                  slotProps={{ htmlInput: { 'data-testid': 'saas-link-license-input' } }}
                />
                <Button
                  variant="contained"
                  startIcon={
                    busy === 'link' ? (
                      <CircularProgress size={16} color="inherit" />
                    ) : (
                      <VpnKeyIcon />
                    )
                  }
                  onClick={handleLinkLicense}
                  disabled={busy !== null}
                  data-testid="saas-link-license-btn"
                  sx={{ flexShrink: 0, whiteSpace: 'nowrap', px: 2 }}
                >
                  {isVi ? 'Liên kết' : 'Link Key'}
                </Button>
                <Button
                  variant="outlined"
                  startIcon={busy === 'recheck' ? <CircularProgress size={16} /> : <RefreshIcon />}
                  onClick={handleRecheck}
                  disabled={busy !== null}
                  data-testid="saas-recheck-license-btn"
                  sx={{ flexShrink: 0, whiteSpace: 'nowrap', px: 2 }}
                >
                  {isVi ? 'Kiểm tra' : 'Recheck'}
                </Button>
              </Box>
            </Box>

            <Divider />

            {/* Change Password */}
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 600 }}>
                {isVi ? 'Đổi mật khẩu bảo mật' : 'Change Password'}
              </Typography>
              <Stack spacing={1.25}>
                <TextField
                  size="small"
                  type="password"
                  label={isVi ? 'Mật khẩu hiện tại' : 'Current Password'}
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  disabled={busy !== null}
                />
                <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25}>
                  <TextField
                    size="small"
                    fullWidth
                    type="password"
                    label={isVi ? 'Mật khẩu mới (>= 8 ký tự)' : 'New Password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    disabled={busy !== null}
                  />
                  <TextField
                    size="small"
                    fullWidth
                    type="password"
                    label={isVi ? 'Xác nhận mật khẩu mới' : 'Confirm New Password'}
                    value={confirmNewPassword}
                    onChange={(e) => setConfirmNewPassword(e.target.value)}
                    disabled={busy !== null}
                  />
                </Stack>
                <Box>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={
                      busy === 'password' ? <CircularProgress size={14} /> : <LockResetIcon />
                    }
                    onClick={handleChangePassword}
                    disabled={busy !== null}
                  >
                    {isVi ? 'Cập nhật mật khẩu' : 'Update Password'}
                  </Button>
                </Box>
              </Stack>
            </Box>

            <Divider />

            {/* PDPL Data Subject Rights (Luật 91/2025/QH15) */}
            <Box data-testid="pdpl-data-rights-section">
              <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 700 }}>
                {isVi
                  ? 'Quyền dữ liệu cá nhân (Luật 91/2025/QH15)'
                  : 'Personal Data Rights (PDPL 91/2025)'}
              </Typography>
              <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap', mb: 1.25 }}>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={
                    busy === 'export_account' ? (
                      <CircularProgress size={14} />
                    ) : (
                      <DataObjectIcon fontSize="small" />
                    )
                  }
                  onClick={handleExportAccountJson}
                  disabled={busy !== null}
                  data-testid="saas-export-account-btn"
                >
                  {isVi ? 'Tải dữ liệu tài khoản (.json)' : 'Export Account Data (.json)'}
                </Button>
                <Button
                  size="small"
                  variant="outlined"
                  startIcon={<PolicyOutlinedIcon fontSize="small" />}
                  onClick={() => setPrivacyOpen(true)}
                  data-testid="saas-open-privacy-btn"
                >
                  {isVi ? 'Chính sách bảo vệ dữ liệu' : 'Privacy Policy'}
                </Button>
                {webMode && (
                  <Button
                    size="small"
                    color="warning"
                    variant="outlined"
                    startIcon={<CleaningServicesOutlinedIcon fontSize="small" />}
                    onClick={() => setWipeLocalConfirmOpen((v) => !v)}
                    disabled={busy !== null}
                    data-testid="saas-wipe-local-toggle-btn"
                  >
                    {isVi ? 'Xóa dữ liệu trên trình duyệt này' : 'Clear This Browser Data'}
                  </Button>
                )}
              </Stack>

              {webMode && wipeLocalConfirmOpen && (
                <Alert severity="warning" sx={{ mb: 1.25 }}>
                  <Typography variant="caption" sx={{ display: 'block', mb: 1 }}>
                    {isVi
                      ? 'Dành cho máy tính dùng chung: thao tác này sẽ xóa toàn bộ báo giá & file CAD đang lưu trong trình duyệt này (hãy tải gói sao lưu .smartcut.zip trước nếu cần giữ lại).'
                      : 'For shared computers: this removes all quotes & CAD files stored locally in this browser. Export a `.smartcut.zip` backup first if needed.'}
                  </Typography>
                  <Stack direction="row" spacing={1}>
                    <Button
                      size="small"
                      color="warning"
                      variant="contained"
                      onClick={handleWipeLocalBrowserData}
                      disabled={busy !== null}
                      data-testid="saas-wipe-local-confirm-btn"
                    >
                      {busy === 'wipe_local'
                        ? isVi
                          ? 'Đang xóa...'
                          : 'Clearing...'
                        : isVi
                          ? 'Xác nhận xóa dữ liệu trình duyệt'
                          : 'Confirm Clear Browser Data'}
                    </Button>
                    <Button
                      size="small"
                      onClick={() => setWipeLocalConfirmOpen(false)}
                      disabled={busy !== null}
                    >
                      {isVi ? 'Hủy' : 'Cancel'}
                    </Button>
                  </Stack>
                </Alert>
              )}

              <Box>
                <Button
                  size="small"
                  color="error"
                  variant="text"
                  startIcon={<DeleteOutlineIcon fontSize="small" />}
                  onClick={() => {
                    setDeletePanelOpen((v) => !v);
                    setError(null);
                  }}
                  disabled={busy !== null}
                  data-testid="saas-delete-account-toggle-btn"
                >
                  {isVi
                    ? 'Xóa vĩnh viễn tài khoản & dữ liệu trên máy chủ...'
                    : 'Permanently delete account & server data...'}
                </Button>
              </Box>

              {deletePanelOpen && (
                <Alert severity="error" sx={{ mt: 1 }} data-testid="saas-delete-account-panel">
                  <Typography variant="caption" sx={{ display: 'block', mb: 1 }}>
                    {isVi
                      ? 'Thao tác này xóa vĩnh viễn tài khoản, SĐT/Email, lịch sử đồng ý, báo cáo góp ý và mọi bản sao cũ trên máy chủ SmartCut (không thể khôi phục). Dữ liệu báo giá trên máy tính của bạn vẫn được giữ lại.'
                      : 'This permanently deletes your account, phone/email, consent logs, feedback reports, and any legacy cloud copy from SmartCut servers (irreversible). Local quotes on your device stay untouched.'}
                  </Typography>
                  <Stack spacing={1}>
                    <TextField
                      size="small"
                      type="password"
                      label={isVi ? 'Nhập mật khẩu hiện tại để xác nhận' : 'Current password'}
                      value={deletePassword}
                      onChange={(e) => setDeletePassword(e.target.value)}
                      disabled={busy !== null}
                      slotProps={{ htmlInput: { 'data-testid': 'saas-delete-account-password' } }}
                    />
                    <FormControlLabel
                      sx={{ m: 0 }}
                      control={
                        <Checkbox
                          size="small"
                          checked={deleteConfirmed}
                          onChange={(e) => setDeleteConfirmed(e.target.checked)}
                          disabled={busy !== null}
                          inputProps={{ 'data-testid': 'saas-delete-account-confirm-checkbox' } as React.InputHTMLAttributes<HTMLInputElement>}
                        />
                      }
                      label={
                        <Typography variant="caption">
                          {isVi
                            ? 'Tôi xác nhận muốn xóa vĩnh viễn tài khoản và toàn bộ dữ liệu cá nhân trên máy chủ.'
                            : 'I confirm permanent deletion of my account and all server-side personal data.'}
                        </Typography>
                      }
                    />
                    <Stack direction="row" spacing={1}>
                      <Button
                        size="small"
                        color="error"
                        variant="contained"
                        onClick={handleDeleteAccount}
                        disabled={busy !== null || !deletePassword || !deleteConfirmed}
                        data-testid="saas-delete-account-submit-btn"
                      >
                        {busy === 'delete_account'
                          ? isVi
                            ? 'Đang xóa...'
                            : 'Deleting...'
                          : isVi
                            ? 'Xóa vĩnh viễn tài khoản'
                            : 'Delete Account Forever'}
                      </Button>
                      <Button
                        size="small"
                        onClick={() => {
                          setDeletePanelOpen(false);
                          setDeletePassword('');
                          setDeleteConfirmed(false);
                        }}
                        disabled={busy !== null}
                      >
                        {isVi ? 'Hủy' : 'Cancel'}
                      </Button>
                    </Stack>
                  </Stack>
                </Alert>
              )}
            </Box>
          </Stack>
        </DialogContent>
        <DialogActions
          sx={{
            px: isMobile ? 2 : 3,
            py: 1.5,
            pb: isMobile ? 'calc(12px + env(safe-area-inset-bottom, 0px))' : 1.5,
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 1,
          }}
        >
          <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
            <Button
              color="error"
              variant="outlined"
              size="small"
              startIcon={webMode ? <LogoutIcon /> : <LinkOffIcon />}
              onClick={handleLogout}
              disabled={busy !== null}
              data-testid="saas-logout-btn"
            >
              {webMode
                ? isVi
                  ? 'Đăng xuất (Giữ dữ liệu máy này)'
                  : 'Sign Out (Keep Local Data)'
                : isVi
                  ? 'Đăng xuất tài khoản (Giữ dữ liệu máy)'
                  : 'Sign Out (Keep Local Data)'}
            </Button>
            <Button
              variant="outlined"
              size="small"
              startIcon={<DownloadIcon />}
              onClick={handleDownloadBackup}
              disabled={busy !== null}
              data-testid="saas-download-backup-btn"
            >
              {guestRestricted
                ? isVi
                  ? '🔒 Tải gói sao lưu'
                  : '🔒 Download Backup'
                : webMode
                  ? isVi
                    ? 'Tải sao lưu (.smartcut.zip)'
                    : 'Download (.smartcut.zip)'
                  : isVi
                    ? 'Tải sao lưu .db'
                    : 'Download .db'}
            </Button>
          </Stack>
          <Button onClick={onClose} disabled={busy !== null}>
            {isVi ? 'Đóng' : 'Close'}
          </Button>
        </DialogActions>
      </Dialog>
      <PrivacyPolicyDialog open={privacyOpen} onClose={() => setPrivacyOpen(false)} />
    </>
  );
}
