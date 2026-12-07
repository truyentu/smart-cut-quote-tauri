import { Chip, CircularProgress, Tooltip } from '@mui/material';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import CloudDownloadOutlinedIcon from '@mui/icons-material/CloudDownloadOutlined';
import CloudOffIcon from '@mui/icons-material/CloudOff';
import WarningAmberIcon from '@mui/icons-material/WarningAmber';
import LockClockIcon from '@mui/icons-material/LockClock';
import { useI18n } from '../../i18n';
import { isWebPlatform } from '../../platform';
import type { CloudSyncState } from '../../platform/web/CloudSyncManager';

interface CloudSyncBadgeProps {
  syncState: CloudSyncState;
  pendingZalo?: boolean;
  onConflictClick: () => void;
  onAccountClick?: () => void;
}

export default function CloudSyncBadge({
  syncState,
  pendingZalo = false,
  onConflictClick,
  onAccountClick,
}: CloudSyncBadgeProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const webMode = isWebPlatform();

  if (syncState.status === 'idle') {
    return null;
  }

  if (syncState.status === 'conflict') {
    return (
      <Tooltip
        title={
          isVi
            ? 'Phát hiện bản sao cũ khác phiên bản. Bấm để xem tùy chọn.'
            : 'Version mismatch detected. Click to review options.'
        }
      >
        <Chip
          data-testid="cloud-sync-badge"
          data-sync-status="conflict"
          size="small"
          color="error"
          icon={<WarningAmberIcon fontSize="small" />}
          label={isVi ? 'Cần xem bản sao cũ' : 'Review copy'}
          onClick={onConflictClick}
          sx={{ fontWeight: 600, cursor: 'pointer' }}
        />
      </Tooltip>
    );
  }

  if (syncState.status === 'syncing') {
    return (
      <Chip
        data-testid="cloud-sync-badge"
        data-sync-status="syncing"
        size="small"
        color="info"
        icon={<CircularProgress size={12} color="inherit" />}
        label={isVi ? 'Đang tải dữ liệu cũ...' : 'Downloading backup...'}
      />
    );
  }

  if (syncState.status === 'offline') {
    return (
      <Tooltip
        title={
          syncState.lastError ||
          (isVi
            ? 'Dữ liệu xưởng vẫn đang lưu an toàn 100% trên thiết bị này.'
            : 'Workshop data remains safely stored 100% on this device.')
        }
      >
        <Chip
          data-testid="cloud-sync-badge"
          data-sync-status="offline"
          size="small"
          color="warning"
          variant="outlined"
          icon={<CloudOffIcon fontSize="small" />}
          label={isVi ? 'Lưu trên máy (Offline)' : 'Local Only (Offline)'}
          onClick={onAccountClick}
          sx={{ cursor: onAccountClick ? 'pointer' : 'default' }}
        />
      </Tooltip>
    );
  }

  if (syncState.status === 'readonly') {
    if (pendingZalo) {
      return (
        <Tooltip
          title={
            isVi
              ? 'Tài khoản đang chờ Admin duyệt xác thực Zalo 0377.472.967 để mở khóa đầy đủ tính năng. Dữ liệu xưởng lưu cục bộ 100% trên máy này.'
              : 'Account is awaiting Zalo 0377.472.967 verification. Workshop data stays 100% local on this device.'
          }
        >
          <Chip
            data-testid="cloud-sync-badge"
            data-sync-status="pending_zalo"
            size="small"
            color="warning"
            icon={<LockClockIcon fontSize="small" />}
            label={isVi ? 'Chờ duyệt Zalo' : 'Pending Zalo'}
            onClick={onAccountClick}
            sx={{ cursor: onAccountClick ? 'pointer' : 'default', fontWeight: 600 }}
          />
        </Tooltip>
      );
    }

    return (
      <Tooltip
        title={
          webMode
            ? isVi
              ? 'Gói bản quyền đã hết hạn — chế độ chỉ xem & sao lưu .smartcut.zip'
              : 'License expired — read-only & .smartcut.zip backup mode'
            : isVi
              ? 'Tài khoản bản quyền đã hết hạn — dữ liệu trên máy tính vẫn thuộc toàn quyền của bạn'
              : 'Account license expired — local PC data remains 100% yours'
        }
      >
        <Chip
          data-testid="cloud-sync-badge"
          data-sync-status="readonly"
          size="small"
          color="default"
          icon={<LockClockIcon fontSize="small" />}
          label={isVi ? 'Chỉ xem (Hết hạn)' : 'Read-only'}
          onClick={onAccountClick}
          sx={{ cursor: onAccountClick ? 'pointer' : 'default' }}
        />
      </Tooltip>
    );
  }

  if (syncState.hasLegacyCloudCopy) {
    return (
      <Tooltip
        title={
          isVi
            ? 'Còn bản sao dữ liệu cũ trên máy chủ từ trước khi chuyển sang Local-First. Bấm để tải về máy hoặc xóa vĩnh viễn bản sao trên máy chủ.'
            : 'A legacy cloud snapshot still exists from before Local-First migration. Click to download or permanently delete it from the server.'
        }
      >
        <Chip
          data-testid="cloud-sync-badge"
          data-sync-status="legacy_cloud_copy"
          size="small"
          color="warning"
          variant="outlined"
          icon={<CloudDownloadOutlinedIcon fontSize="small" />}
          label={isVi ? 'Còn bản sao Cloud cũ' : 'Legacy cloud copy'}
          onClick={onAccountClick}
          sx={{ cursor: onAccountClick ? 'pointer' : 'default', fontWeight: 600 }}
        />
      </Tooltip>
    );
  }

  return (
    <Tooltip
      title={
        isVi
          ? 'Chế độ Local-First (Luật 91/2025): 100% báo giá, khách hàng & bản vẽ CAD lưu cục bộ trên máy này — không đẩy lên máy chủ SmartCut. Bấm để quản lý tài khoản & tải sao lưu .smartcut.zip.'
          : 'Local-First Mode: 100% of quotes, clients & CAD files stay on this device — never uploaded to SmartCut servers. Click to manage account & export .smartcut.zip backup.'
      }
    >
      <Chip
        data-testid="cloud-sync-badge"
        data-sync-status="local"
        size="small"
        color="success"
        variant="outlined"
        icon={<ShieldOutlinedIcon fontSize="small" />}
        label={isVi ? 'Lưu trên máy này' : 'Saved on this device'}
        onClick={onAccountClick}
        sx={{ cursor: onAccountClick ? 'pointer' : 'default' }}
      />
    </Tooltip>
  );
}
