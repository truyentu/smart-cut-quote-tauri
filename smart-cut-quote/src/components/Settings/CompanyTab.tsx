/**
 * Company Information Tab
 * Configure company details for PDF output
 */

import { useState, useEffect } from 'react';
import {
  Box,
  Button,
  TextField,
  Typography,
  Alert,
  Snackbar,
  Paper,
  FormControlLabel,
  Switch,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  Chip,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  CircularProgress,
} from '@mui/material';
import SaveIcon from '@mui/icons-material/Save';
import QrCode2Icon from '@mui/icons-material/QrCode2';
import BackupIcon from '@mui/icons-material/Backup';
import RestoreIcon from '@mui/icons-material/Restore';
import StorageIcon from '@mui/icons-material/Storage';
import CloudSyncIcon from '@mui/icons-material/CloudSync';
import LinkOffIcon from '@mui/icons-material/LinkOff';

import {
  getDesktopCloudSyncManager,
  isWebPlatform,
} from '../../platform';
import { useCloudSyncState } from '../SaaS/useCloudSyncState';
import {
  isWebGuestRestricted,
  openWebAuthModal,
  useWebGuestMode,
} from '../../services/webGuestMode';

import {
  query,
  execute,
  CompanyInfo,
  getAppSettings,
  updateAppSettings,
} from '../../services/database';
import {
  getAutoCrashReportEnabled,
  setAutoCrashReportEnabled,
} from '../../services/feedbackService';
import {
  VIETNAM_BANKS,
  generateVietQrDataUrl,
  isVietQrConfigured,
} from '../../services/vietQrService';
import {
  backupDatabaseWithDialog,
  executeDatabaseRestore,
  formatBytes,
  getDatabaseInfo,
  pickAndValidateBackupFile,
  type BackupValidationResult,
  type DatabaseInfo,
} from '../../services/databaseBackupService';
import { useI18n } from '../../i18n';
import { getMobileSafeSnackbarProps, useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import { useUiPreferencesStore } from '../../stores/uiPreferencesStore';

export default function CompanyTab() {
  const { t, language } = useI18n();
  const isVi = language === 'vi';
  const webMode = isWebPlatform();
  const guestRestricted = useWebGuestMode() !== 'none';
  const { isMobile } = useResponsiveLayout();
  const { syncState, session } = useCloudSyncState();
  const [company, setCompany] = useState<CompanyInfo>({
    company_name: '',
    business_no: '',
    address_line1: '',
    address_line2: '',
    city: '',
    state: '',
    zip: '',
    country: '',
    phone: '',
    email: '',
    website: '',
  });
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [autoCrashReport, setAutoCrashReport] = useState<boolean>(() => getAutoCrashReportEnabled());
  const showWorkflowHints = useUiPreferencesStore((s) => s.showWorkflowHints);
  const setShowWorkflowHints = useUiPreferencesStore((s) => s.setShowWorkflowHints);

  // Payment / VietQR settings (stored in settings KV table)
  const [bankBin, setBankBin] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccountNo, setBankAccountNo] = useState('');
  const [bankAccountName, setBankAccountName] = useState('');
  const [defaultDepositPercent, setDefaultDepositPercent] = useState<number>(50);
  const [showVietQrInPdf, setShowVietQrInPdf] = useState<boolean>(true);
  const [qrPreviewUrl, setQrPreviewUrl] = useState<string | null>(null);

  // Backup / Restore state (Package 3)
  const [dbInfo, setDbInfo] = useState<DatabaseInfo | null>(null);
  const [lastBackupAt, setLastBackupAt] = useState<string>('');
  const [backingUp, setBackingUp] = useState<boolean>(false);
  const [restoring, setRestoring] = useState<boolean>(false);
  const [pendingRestore, setPendingRestore] = useState<{
    filePath: string;
    validation: BackupValidationResult;
  } | null>(null);

  useEffect(() => {
    const loadCompany = async () => {
      try {
        setLoading(true);
        const [results, appSettings] = await Promise.all([
          query<CompanyInfo>('SELECT * FROM company_info LIMIT 1'),
          getAppSettings(),
        ]);
        if (results.length > 0) {
          setCompany(results[0]);
        }
        setBankBin(appSettings.bank_bin || '');
        setBankName(appSettings.bank_name || '');
        setBankAccountNo(appSettings.bank_account_no || '');
        setBankAccountName(appSettings.bank_account_name || '');
        setDefaultDepositPercent(appSettings.default_deposit_percent ?? 50);
        setShowVietQrInPdf(appSettings.show_vietqr_in_pdf ?? true);
        setLastBackupAt(appSettings.last_backup_at || '');
        getDatabaseInfo().then(setDbInfo).catch(() => {});
      } catch (err: any) {
        setError(err.message || t.settings.failedToLoad);
      } finally {
        setLoading(false);
      }
    };

    loadCompany();
  }, []);

  const handleBackupDatabase = async () => {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'export_dxf' });
      return;
    }
    try {
      setBackingUp(true);
      const res = await backupDatabaseWithDialog();
      if (res) {
        setLastBackupAt(new Date().toISOString());
        setSuccess(`Đã sao lưu dữ liệu thành công (${formatBytes(res.sizeBytes)})`);
        getDatabaseInfo().then(setDbInfo).catch(() => {});
      }
    } catch (err: any) {
      setError(err?.message || String(err) || 'Không thể sao lưu dữ liệu');
    } finally {
      setBackingUp(false);
    }
  };

  const handlePickRestoreFile = async () => {
    if (isWebGuestRestricted()) {
      openWebAuthModal({ initialTab: 'register', reason: 'export_dxf' });
      return;
    }
    try {
      const picked = await pickAndValidateBackupFile();
      if (!picked) return;
      if (!picked.validation.valid) {
        setError(picked.validation.error || 'File sao lưu không hợp lệ');
        return;
      }
      setPendingRestore(picked);
    } catch (err: any) {
      setError(err?.message || String(err) || 'Không thể kiểm tra file sao lưu');
    }
  };

  const handleConfirmRestore = async () => {
    if (!pendingRestore) return;
    try {
      setRestoring(true);
      await executeDatabaseRestore(pendingRestore.filePath);
      setPendingRestore(null);
      setSuccess('Khôi phục dữ liệu thành công! Ứng dụng sẽ tự tải lại...');
      setTimeout(() => {
        window.location.reload();
      }, 1000);
    } catch (err: any) {
      setError(err?.message || String(err) || 'Không thể khôi phục dữ liệu');
      setRestoring(false);
    }
  };

  // Generate live offline VietQR preview whenever bank settings are valid
  useEffect(() => {
    let active = true;
    if (!isVietQrConfigured(bankBin, bankAccountNo)) {
      setQrPreviewUrl(null);
      return;
    }
    generateVietQrDataUrl(
      {
        bankBin,
        accountNumber: bankAccountNo,
        amount: 500000,
        purpose: 'COC BAO GIA MAU',
      },
      160
    )
      .then((url) => {
        if (active) setQrPreviewUrl(url);
      })
      .catch(() => {
        if (active) setQrPreviewUrl(null);
      });
    return () => {
      active = false;
    };
  }, [bankBin, bankAccountNo]);

  const handleSave = async () => {
    try {
      setSaving(true);

      if (company.id) {
        // Update existing
        await execute(
          `UPDATE company_info SET
            company_name = ?, business_no = ?, address_line1 = ?, address_line2 = ?,
            city = ?, state = ?, zip = ?, country = ?, phone = ?, email = ?, website = ?,
            updated_at = datetime('now')
          WHERE id = ?`,
          [
            company.company_name, company.business_no, company.address_line1, company.address_line2,
            company.city, company.state, company.zip, company.country,
            company.phone, company.email, company.website, company.id,
          ]
        );
      } else {
        // Insert new
        await execute(
          `INSERT INTO company_info (
            company_name, business_no, address_line1, address_line2,
            city, state, zip, country, phone, email, website
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            company.company_name, company.business_no, company.address_line1, company.address_line2,
            company.city, company.state, company.zip, company.country,
            company.phone, company.email, company.website,
          ]
        );
      }

      await updateAppSettings({
        bank_bin: bankBin.trim(),
        bank_name: bankName.trim(),
        bank_account_no: bankAccountNo.trim(),
        bank_account_name: bankAccountName.trim(),
        default_deposit_percent: defaultDepositPercent,
        show_vietqr_in_pdf: showVietQrInPdf,
      });

      setSuccess('Đã lưu thông tin công ty & tài khoản thanh toán');
    } catch (err: any) {
      setError(err.message || 'Failed to save company info');
    } finally {
      setSaving(false);
    }
  };

  const handleChange = (field: keyof CompanyInfo) => (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    setCompany({ ...company, [field]: e.target.value });
  };

  if (loading) {
    return <Typography>{t.common.loading}</Typography>;
  }

  return (
    <Box>
      <Typography variant="h6" gutterBottom>
        {t.settings.companyInformation}
      </Typography>
      <Typography variant="body2" color="text.secondary" gutterBottom>
        {t.settings.companyInfoPdfNote}
      </Typography>

      <Box sx={{ display: 'grid', gap: 3, maxWidth: 600, mt: 2 }}>
        {/* Basic Info */}
        <Paper sx={{ p: 2 }}>
          <Typography variant="subtitle1" fontWeight="bold" gutterBottom>
            {t.settings.companyDetails}
          </Typography>
          <Box sx={{ display: 'grid', gap: 2 }}>
            <TextField
              label={t.settings.companyName}
              value={company.company_name || ''}
              onChange={handleChange('company_name')}
              required
              fullWidth
            />
            <TextField
              label={t.settings.companyAbn}
              value={company.business_no || ''}
              onChange={handleChange('business_no')}
              fullWidth
            />
          </Box>
        </Paper>

        {/* Address */}
        <Paper sx={{ p: 2 }}>
          <Typography variant="subtitle1" fontWeight="bold" gutterBottom>
            {t.settings.companyAddress}
          </Typography>
          <Box sx={{ display: 'grid', gap: 2 }}>
            <TextField
              label={t.settings.companyAddressLine1}
              value={company.address_line1 || ''}
              onChange={handleChange('address_line1')}
              fullWidth
            />
            <TextField
              label={t.settings.companyAddressLine2}
              value={company.address_line2 || ''}
              onChange={handleChange('address_line2')}
              fullWidth
            />
            <Box sx={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 2 }}>
              <TextField
                label={t.settings.companyCity}
                value={company.city || ''}
                onChange={handleChange('city')}
              />
              <TextField
                label={t.settings.companyState}
                value={company.state || ''}
                onChange={handleChange('state')}
              />
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 2 }}>
              <TextField
                label={t.settings.companyZip}
                value={company.zip || ''}
                onChange={handleChange('zip')}
              />
              <TextField
                label={t.settings.companyCountry}
                value={company.country || ''}
                onChange={handleChange('country')}
              />
            </Box>
          </Box>
        </Paper>

        {/* Contact */}
        <Paper sx={{ p: 2 }}>
          <Typography variant="subtitle1" fontWeight="bold" gutterBottom>
            {t.settings.contactInformation}
          </Typography>
          <Box sx={{ display: 'grid', gap: 2 }}>
            <TextField
              label={t.settings.companyPhone}
              value={company.phone || ''}
              onChange={handleChange('phone')}
              inputProps={{ inputMode: 'tel' }}
              fullWidth
            />
            <TextField
              label={t.settings.companyEmail}
              value={company.email || ''}
              onChange={handleChange('email')}
              type="email"
              fullWidth
            />
            <TextField
              label={t.settings.companyWebsite}
              value={company.website || ''}
              onChange={handleChange('website')}
              fullWidth
            />
          </Box>
        </Paper>

        {/* Payment / Offline VietQR Settings */}
        <Paper sx={{ p: 2 }}>
          <Typography
            variant="subtitle1"
            fontWeight="bold"
            gutterBottom
            sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
          >
            <QrCode2Icon color="primary" fontSize="small" />
            Thông tin thanh toán & Mã VietQR (Tạo offline trên PDF)
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 2 }}>
            Mã QR chuyển khoản chuẩn NAPAS 24/7 được tạo hoàn toàn offline trên máy và tự động in vào chân báo giá PDF.
          </Typography>
          <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr auto' }, gap: 2, alignItems: 'start' }}>
            <Box sx={{ display: 'grid', gap: 1.5 }}>
              <FormControl fullWidth size="small">
                <InputLabel>Ngân hàng</InputLabel>
                <Select
                  label="Ngân hàng"
                  value={VIETNAM_BANKS.some((b) => b.bin === bankBin) ? bankBin : bankBin ? '__custom__' : ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    if (val === '__custom__') {
                      setBankBin('');
                      setBankName('');
                      return;
                    }
                    const found = VIETNAM_BANKS.find((b) => b.bin === val);
                    setBankBin(val);
                    if (found) setBankName(found.shortName);
                  }}
                >
                  <MenuItem value="">— Chưa chọn ngân hàng —</MenuItem>
                  {VIETNAM_BANKS.map((bank) => (
                    <MenuItem key={bank.bin} value={bank.bin}>
                      {bank.shortName} ({bank.bin})
                    </MenuItem>
                  ))}
                  <MenuItem value="__custom__">Ngân hàng khác (Nhập mã BIN thủ công)</MenuItem>
                </Select>
              </FormControl>

              <Box sx={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 1.5 }}>
                <TextField
                  size="small"
                  label="Mã BIN (6 số)"
                  value={bankBin}
                  onChange={(e) => setBankBin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="VD: 970436"
                  inputProps={{ inputMode: 'numeric' }}
                />
                <TextField
                  size="small"
                  label="Tên hiển thị ngân hàng"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  placeholder="VD: Vietcombank"
                />
              </Box>

              <TextField
                size="small"
                label="Số tài khoản"
                value={bankAccountNo}
                onChange={(e) => setBankAccountNo(e.target.value.trim())}
                placeholder="VD: 0123456789"
                inputProps={{ inputMode: 'numeric' }}
                fullWidth
              />
              <TextField
                size="small"
                label="Tên chủ tài khoản"
                value={bankAccountName}
                onChange={(e) => setBankAccountName(e.target.value.toUpperCase())}
                placeholder="VD: CONG TY TNHH CO KHI ABC"
                fullWidth
              />

              <Box>
                <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 0.5 }}>
                  Tỷ lệ đặt cọc mặc định khi tạo VietQR:
                </Typography>
                <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                  {[0, 30, 50, 100].map((pct) => (
                    <Chip
                      key={pct}
                      size="small"
                      label={pct === 0 ? 'Không cọc' : pct === 100 ? 'Thanh toán 100%' : `Cọc ${pct}%`}
                      color={defaultDepositPercent === pct ? 'primary' : 'default'}
                      variant={defaultDepositPercent === pct ? 'filled' : 'outlined'}
                      onClick={() => setDefaultDepositPercent(pct)}
                    />
                  ))}
                </Box>
              </Box>

              <FormControlLabel
                control={
                  <Switch
                    checked={showVietQrInPdf}
                    onChange={(e) => setShowVietQrInPdf(e.target.checked)}
                    size="small"
                  />
                }
                label="Mặc định in mã VietQR trên báo giá PDF"
              />
            </Box>

            {/* Live VietQR preview */}
            <Box
              sx={{
                width: 148,
                p: 1,
                border: '1px dashed',
                borderColor: 'divider',
                borderRadius: 1,
                textAlign: 'center',
                bgcolor: 'background.default',
              }}
            >
              {qrPreviewUrl ? (
                <>
                  <img
                    src={qrPreviewUrl}
                    alt="VietQR Preview"
                    style={{ width: 124, height: 124, display: 'block', margin: '0 auto' }}
                  />
                  <Typography variant="caption" color="success.main" fontWeight="medium">
                    Mã VietQR hợp lệ
                  </Typography>
                </>
              ) : (
                <Box sx={{ py: 4 }}>
                  <QrCode2Icon sx={{ fontSize: 40, color: 'text.disabled' }} />
                  <Typography variant="caption" color="text.secondary" display="block">
                    Nhập Ngân hàng & STK để xem trước QR
                  </Typography>
                </Box>
              )}
            </Box>
          </Box>
        </Paper>

        {/* Optional Desktop Two-Way Cloud Sync (Phase 3B) */}
        {!webMode && (
          <Paper sx={{ p: 2 }} data-testid="settings-desktop-cloud-sync-card">
            <Typography
              variant="subtitle1"
              fontWeight="bold"
              gutterBottom
              sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
            >
              <CloudSyncIcon color="primary" fontSize="small" />
              {isVi
                ? 'Đồng bộ Đám mây Hai chiều (Tùy chọn — Desktop ↔ Web SaaS)'
                : 'Optional Two-Way Cloud Sync (Desktop ↔ Web SaaS)'}
            </Typography>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
              {isVi
                ? 'Chế độ Offline-First mặc định luôn hoạt động độc lập. Khi kết nối tài khoản đám mây, toàn bộ báo giá và bản vẽ CAD (.dxf) được đồng bộ hai chiều với https://smartcut-app.pages.dev.'
                : 'Offline-First mode always works independently. Connect a cloud account to sync quotes and CAD drawings (.dxf) two-way with https://smartcut-app.pages.dev.'}
            </Typography>

            {session ? (
              <>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 1.5 }}>
                  <Chip
                    size="small"
                    color="success"
                    label={`${session.me.user.company_name} (${session.me.user.phone_display || session.me.user.phone || session.me.user.email || ''})`}
                  />
                  <Chip
                    size="small"
                    variant="outlined"
                    label={`Rev #${syncState.revision} • ${session.me.license.status}`}
                  />
                </Box>
                <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
                  <Button
                    variant="contained"
                    size="small"
                    startIcon={<CloudSyncIcon />}
                    onClick={() => {
                      void getDesktopCloudSyncManager()?.reconcileNow();
                    }}
                    data-testid="settings-cloud-sync-now-btn"
                  >
                    {isVi ? 'Đồng bộ ngay' : 'Sync Now'}
                  </Button>
                  <Button
                    variant="outlined"
                    size="small"
                    onClick={() => {
                      window.dispatchEvent(new CustomEvent('smartcut-open-saas-account'));
                    }}
                    data-testid="settings-cloud-manage-btn"
                  >
                    {isVi ? 'Quản lý tài khoản đám mây' : 'Manage Cloud Account'}
                  </Button>
                  <Button
                    variant="outlined"
                    color="error"
                    size="small"
                    startIcon={<LinkOffIcon />}
                    onClick={() => {
                      void getDesktopCloudSyncManager()?.disconnectCloudKeepLocal();
                    }}
                    data-testid="settings-cloud-disconnect-btn"
                  >
                    {isVi
                      ? 'Ngắt kết nối (Giữ dữ liệu cục bộ)'
                      : 'Disconnect (Keep Local Data)'}
                  </Button>
                </Box>
              </>
            ) : (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                <Chip
                  size="small"
                  variant="outlined"
                  label={
                    isVi
                      ? 'Đang chạy Offline độc lập trên máy tính'
                      : 'Running 100% Offline locally'
                  }
                />
                <Button
                  variant="outlined"
                  color="primary"
                  size="small"
                  startIcon={<CloudSyncIcon />}
                  onClick={() => {
                    window.dispatchEvent(new CustomEvent('smartcut-open-desktop-cloud-auth'));
                  }}
                  data-testid="settings-cloud-connect-btn"
                >
                  {isVi ? 'Kết nối Tài khoản Đám mây...' : 'Connect Cloud Account...'}
                </Button>
              </Box>
            )}
          </Paper>
        )}

        {/* Database 1-Click Backup & Restore (Package 3) */}
        <Paper sx={{ p: 2 }}>
          <Typography
            variant="subtitle1"
            fontWeight="bold"
            gutterBottom
            sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
          >
            <StorageIcon color="primary" fontSize="small" />
            Sao lưu & Khôi phục dữ liệu xưởng (1-Click Backup)
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1.5 }}>
            Sao lưu toàn bộ kho vật tư, bảng giá cắt, phôi đề-xê, danh sách khách hàng và lịch sử báo giá thành 1 file <code>.db</code> duy nhất (nên lưu ra USB hoặc Google Drive/OneDrive).
          </Typography>

          <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mb: 1.5 }}>
            {dbInfo && (
              <Chip
                size="small"
                variant="outlined"
                label={`Dung lượng dữ liệu: ${formatBytes(dbInfo.sizeBytes)}`}
              />
            )}
            <Chip
              size="small"
              color={lastBackupAt ? 'success' : 'warning'}
              variant="outlined"
              label={
                lastBackupAt
                  ? `Sao lưu gần nhất: ${new Date(lastBackupAt).toLocaleString('vi-VN')}`
                  : 'Chưa từng sao lưu dữ liệu'
              }
            />
          </Box>

          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
            <Button
              variant="contained"
              color="primary"
              startIcon={backingUp ? <CircularProgress size={16} color="inherit" /> : <BackupIcon />}
              onClick={handleBackupDatabase}
              disabled={backingUp || restoring}
              data-testid="company-backup-db-btn"
            >
              {backingUp
                ? 'Đang sao lưu...'
                : guestRestricted
                  ? '🔒 Sao lưu dữ liệu (.db) — Đăng ký'
                  : 'Sao lưu dữ liệu ngay (.db)'}
            </Button>
            <Button
              variant="outlined"
              color="warning"
              startIcon={<RestoreIcon />}
              onClick={handlePickRestoreFile}
              disabled={backingUp || restoring}
              data-testid="company-restore-db-btn"
            >
              {guestRestricted
                ? '🔒 Khôi phục backup — Đăng ký'
                : 'Khôi phục từ file backup...'}
            </Button>
          </Box>
        </Paper>

        {/* Smart Hover Tooltips & Workflow Hints */}
        <Paper sx={{ p: 2 }}>
          <Typography variant="subtitle1" fontWeight="bold" gutterBottom>
            {isVi
              ? 'Gợi ý thao tác & Hướng dẫn quy trình khi rê chuột'
              : 'Hover Tooltips & Workflow Guidance'}
          </Typography>
          <FormControlLabel
            control={
              <Switch
                checked={showWorkflowHints}
                data-testid="settings-workflow-hints-switch"
                onChange={(e) => {
                  const next = e.target.checked;
                  setShowWorkflowHints(next);
                  setSuccess(
                    next
                      ? isVi
                        ? 'Đã bật gợi ý thao tác & hướng dẫn quy trình khi rê chuột'
                        : 'Enabled hover tooltips & workflow hints'
                      : isVi
                        ? 'Đã tắt gợi ý thao tác khi rê chuột'
                        : 'Disabled hover tooltips & workflow hints'
                  );
                }}
              />
            }
            label={
              isVi
                ? 'Hiển thị mô tả nút bấm & gợi ý bước tiếp theo khi rê con trỏ chuột'
                : 'Show button descriptions and next-step workflow guidance on hover'
            }
          />
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
            {isVi
              ? 'Mặc định BẬT để hỗ trợ người mới làm quen nhanh với quy trình 4 bước (Tải lên → Thư viện → Bố trí → Tổng kết) và các thông số kỹ thuật như Đề-xê, Co-Edge. Khi đã quen tay, bạn có thể tắt ngay tại đây.'
              : 'Enabled by default to guide new users through the 4-step workflow (Upload → Library → Nesting → Summary) and technical options. Turn off anytime once familiar.'}
          </Typography>
        </Paper>

        {/* Telemetry / Auto Crash Reporting */}
        <Paper sx={{ p: 2 }}>
          <Typography variant="subtitle1" fontWeight="bold" gutterBottom>
            Báo cáo sự cố tự động (Crash Reporter)
          </Typography>
          <FormControlLabel
            control={
              <Switch
                checked={autoCrashReport}
                onChange={(e) => {
                  setAutoCrashReport(e.target.checked);
                  setAutoCrashReportEnabled(e.target.checked);
                  setSuccess(
                    e.target.checked
                      ? 'Đã bật tự động gửi báo cáo sự cố kỹ thuật'
                      : 'Đã tắt tự động gửi báo cáo sự cố kỹ thuật'
                  );
                }}
              />
            }
            label="Tự động gửi ngầm báo cáo lỗi kỹ thuật khi phần mềm gặp crash"
          />
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.5 }}>
            Mặc định TẮT theo Luật Bảo vệ Dữ liệu Cá nhân 91/2025. Chỉ bật nếu bạn đồng ý tự động gửi thông tin lỗi kỹ thuật (phiên bản, mã lỗi, stack trace) — tuyệt đối không tự gửi bản vẽ DXF hay dữ liệu báo giá của xưởng.
          </Typography>
        </Paper>

        {/* Save Button */}
        <Button
          variant="contained"
          size="large"
          startIcon={<SaveIcon />}
          onClick={handleSave}
          disabled={saving}
        >
          {saving ? t.settings.saving : t.settings.saveCompanyInfo}
        </Button>
      </Box>

      <Snackbar open={!!error} autoHideDuration={6000} onClose={() => setError(null)} {...getMobileSafeSnackbarProps(isMobile)}>
        <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>
      </Snackbar>
      <Snackbar open={!!success} autoHideDuration={3000} onClose={() => setSuccess(null)} {...getMobileSafeSnackbarProps(isMobile)}>
        <Alert severity="success" onClose={() => setSuccess(null)}>{success}</Alert>
      </Snackbar>

      {/* Restore Confirmation Dialog */}
      <Dialog
        open={Boolean(pendingRestore)}
        onClose={restoring ? undefined : () => setPendingRestore(null)}
        maxWidth="sm"
        fullWidth
        fullScreen={isMobile}
      >
        <DialogTitle>Xác nhận khôi phục cơ sở dữ liệu?</DialogTitle>
        <DialogContent dividers>
          <Alert severity="warning" sx={{ mb: 1.5 }}>
            Toàn bộ dữ liệu hiện tại (báo giá, vật tư, khách hàng) sẽ được thay thế bằng bản sao lưu đã chọn.
          </Alert>
          {pendingRestore && (
            <Box sx={{ display: 'grid', gap: 0.5 }}>
              <Typography variant="body2">
                <strong>File khôi phục:</strong> {pendingRestore.filePath}
              </Typography>
              <Typography variant="body2">
                <strong>Dung lượng:</strong> {formatBytes(pendingRestore.validation.sizeBytes)}
              </Typography>
              <Typography variant="caption" color="text.secondary">
                SHA-256: {pendingRestore.validation.sha256.slice(0, 24)}...
              </Typography>
              <Typography variant="caption" color="success.main" sx={{ mt: 1 }}>
                An toàn: Hệ thống sẽ tự động lưu 1 bản dự phòng (.bak) của dữ liệu hiện tại trước khi ghi đè.
              </Typography>
            </Box>
          )}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPendingRestore(null)} disabled={restoring}>
            Hủy
          </Button>
          <Button
            variant="contained"
            color="warning"
            onClick={handleConfirmRestore}
            disabled={restoring}
            startIcon={restoring ? <CircularProgress size={16} color="inherit" /> : <RestoreIcon />}
          >
            {restoring ? 'Đang khôi phục...' : 'Xác nhận khôi phục & Tải lại'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}
