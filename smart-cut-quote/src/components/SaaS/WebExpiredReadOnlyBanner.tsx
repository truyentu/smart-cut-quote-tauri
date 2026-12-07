import { Alert, Box, Button, Paper, Stack, Typography } from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import VpnKeyIcon from '@mui/icons-material/VpnKey';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { useNavigate } from 'react-router-dom';
import { useI18n } from '../../i18n';
import { backupDatabaseWithDialog } from '../../services/databaseBackupService';
import type { LicenseState } from '../../services/licenseService';

interface WebExpiredReadOnlyBannerProps {
  state: LicenseState | null;
  onOpenAccountDialog: () => void;
}

export function isWebReadOnlyLicenseState(state: LicenseState | null): boolean {
  if (!state) return false;
  return state.state === 'Expired' || state.state === 'Blocked';
}

export default function WebExpiredReadOnlyBanner({
  state,
  onOpenAccountDialog,
}: WebExpiredReadOnlyBannerProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';

  if (!isWebReadOnlyLicenseState(state)) {
    return null;
  }

  const reason =
    state?.state === 'Expired' || state?.state === 'Blocked' ? state.reason : '';

  return (
    <Alert
      severity="error"
      data-testid="web-expired-readonly-banner"
      sx={{ mb: 1.5 }}
      action={
        <Stack direction="row" spacing={1} alignItems="center">
          <Button
            color="inherit"
            size="small"
            variant="outlined"
            startIcon={<DownloadIcon fontSize="small" />}
            onClick={() => void backupDatabaseWithDialog()}
            data-testid="expired-download-db-btn"
          >
            {isVi ? 'Tải .db' : 'Backup .db'}
          </Button>
          <Button
            color="inherit"
            size="small"
            variant="contained"
            startIcon={<VpnKeyIcon fontSize="small" />}
            onClick={onOpenAccountDialog}
            data-testid="expired-open-account-btn"
          >
            {isVi ? 'Gia hạn / Nhập Key' : 'Renew / Link Key'}
          </Button>
        </Stack>
      }
    >
      {reason ||
        (isVi
          ? 'Gói bản quyền đã hết hạn — đang ở chế độ Chỉ xem báo giá cũ & Sao lưu dữ liệu.'
          : 'License expired — Read-only mode for viewing existing quotes & downloading backups.')}
    </Alert>
  );
}

export function WebReadOnlyLockedFeature({
  onOpenAccountDialog,
}: {
  onOpenAccountDialog: () => void;
}) {
  const { language } = useI18n();
  const navigate = useNavigate();
  const isVi = language === 'vi';

  return (
    <Box
      data-testid="web-readonly-locked-feature"
      sx={{
        flex: 1,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        p: 3,
      }}
    >
      <Paper sx={{ p: 4, maxWidth: 600, textAlign: 'center', borderRadius: 2 }} elevation={2}>
        <Typography variant="h6" sx={{ fontWeight: 700, mb: 1 }}>
          {isVi
            ? 'Tính năng tạm khóa do hết hạn gói bản quyền'
            : 'Feature locked — Subscription expired'}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
          {isVi
            ? 'Toàn bộ báo giá cũ của xưởng vẫn được lưu giữ an toàn 100%. Bạn có thể quay về Bảng điều khiển để xem lại báo giá cũ, tải file sao lưu .db về máy, hoặc gia hạn / liên kết mã bản quyền để tiếp tục tạo báo giá mới và chạy Nesting.'
            : 'All your existing quotes remain 100% intact. Return to Dashboard to view saved quotes, download a .db backup, or renew/link a license key to create new quotes and run Nesting.'}
        </Typography>
        <Stack
          direction={{ xs: 'column', sm: 'row' }}
          spacing={1.5}
          useFlexGap
          justifyContent="center"
          sx={{ flexWrap: 'wrap' }}
        >
          <Button
            variant="outlined"
            startIcon={<ArrowBackIcon />}
            onClick={() => navigate('/')}
            sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
          >
            {isVi ? 'Xem báo giá cũ' : 'View Saved Quotes'}
          </Button>
          <Button
            variant="outlined"
            startIcon={<DownloadIcon />}
            onClick={() => void backupDatabaseWithDialog()}
            sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
          >
            {isVi ? 'Tải sao lưu .db' : 'Download .db'}
          </Button>
          <Button
            variant="contained"
            startIcon={<VpnKeyIcon />}
            onClick={onOpenAccountDialog}
            sx={{ flexShrink: 0, whiteSpace: 'nowrap' }}
          >
            {isVi ? 'Gia hạn / Liên kết Key' : 'Renew / Link Key'}
          </Button>
        </Stack>
      </Paper>
    </Box>
  );
}
