import { useState } from 'react';
import {
  Alert,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  Typography,
} from '@mui/material';
import DownloadIcon from '@mui/icons-material/Download';
import CloudDownloadIcon from '@mui/icons-material/CloudDownload';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import { useI18n } from '../../i18n';
import { useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import { getActiveCloudSyncManager } from '../../platform';
import type { CloudConflictInfo } from '../../platform/web/CloudSyncManager';
import { backupDatabaseWithDialog } from '../../services/databaseBackupService';

interface CloudConflictDialogProps {
  open: boolean;
  conflict: CloudConflictInfo | null;
  onClose: () => void;
}

export default function CloudConflictDialog({
  open,
  conflict,
  onClose,
}: CloudConflictDialogProps) {
  const { language } = useI18n();
  const isVi = language === 'vi';
  const { isMobile } = useResponsiveLayout();
  const [busyAction, setBusyAction] = useState<'backup' | 'remote' | 'local' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);

  if (!conflict) {
    return null;
  }

  const handleBackupLocal = async () => {
    setError(null);
    setBusyAction('backup');
    try {
      const res = await backupDatabaseWithDialog();
      if (res) {
        setBackupNotice(
          isVi
            ? 'Đã tải bản sao lưu .db cục bộ về máy an toàn.'
            : 'Local .db backup downloaded safely.',
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleUseRemote = async () => {
    setError(null);
    setBusyAction('remote');
    try {
      await getActiveCloudSyncManager()?.resolveConflictUseRemote();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  const handleKeepLocal = async () => {
    setError(null);
    setBusyAction('local');
    try {
      await getActiveCloudSyncManager()?.resolveConflictKeepLocalForcePush();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={busyAction ? undefined : onClose}
      maxWidth="sm"
      fullWidth
      fullScreen={isMobile}
      data-testid="cloud-conflict-dialog"
    >
      <DialogTitle sx={{ fontWeight: 700 }}>
        {isVi
          ? 'Phát hiện xung đột phiên bản đám mây (409 Conflict)'
          : 'Cloud Workspace Version Conflict (409)'}
      </DialogTitle>
      <DialogContent dividers>
        <Stack spacing={2}>
          <Alert severity="warning">
            {isVi
              ? `Máy tính hoặc tab trình duyệt khác của xưởng vừa lưu phiên bản mới hơn lên đám mây (Đám mây: #${conflict.latestRevision} • Máy này đang dựa trên: #${conflict.expectedRevision}). Hệ thống đã tạm dừng ghi đè để bảo vệ dữ liệu của bạn.`
              : `Another device or browser tab saved a newer version to the cloud (Cloud: #${conflict.latestRevision} • Local base: #${conflict.expectedRevision}). Auto-sync paused to protect your data.`}
          </Alert>

          <Typography variant="body2" color="text.secondary">
            {isVi
              ? 'Bạn có thể tải bản sao lưu .db của máy này về trước, sau đó chọn lấy dữ liệu mới nhất từ Đám mây hoặc giữ dữ liệu trên máy này ghi đè lên Đám mây:'
              : 'You can download a local .db backup first, then choose whether to load the latest Cloud version or overwrite Cloud with this device:'}
          </Typography>

          {backupNotice && <Alert severity="success">{backupNotice}</Alert>}
          {error && <Alert severity="error">{error}</Alert>}

          <Button
            variant="outlined"
            startIcon={<DownloadIcon />}
            onClick={handleBackupLocal}
            disabled={busyAction !== null}
            data-testid="conflict-backup-local"
          >
            {isVi
              ? '1. Tải bản sao lưu cục bộ (.db) về máy trước'
              : '1. Download local (.db) safety backup first'}
          </Button>
        </Stack>
      </DialogContent>
      <DialogActions
        sx={{
          px: isMobile ? 2 : 3,
          py: 2,
          pb: isMobile ? 'calc(16px + env(safe-area-inset-bottom, 0px))' : 2,
          flexWrap: 'wrap',
          gap: 1,
        }}
      >
        <Button onClick={onClose} color="inherit" disabled={busyAction !== null}>
          {isVi ? 'Để sau' : 'Later'}
        </Button>
        <Button
          variant="outlined"
          color="primary"
          startIcon={
            busyAction === 'remote' ? <CircularProgress size={16} /> : <CloudDownloadIcon />
          }
          onClick={handleUseRemote}
          disabled={busyAction !== null}
          data-testid="conflict-use-remote"
        >
          {isVi ? 'Lấy bản từ Đám mây' : 'Use Cloud Version'}
        </Button>
        <Button
          variant="contained"
          color="warning"
          startIcon={
            busyAction === 'local' ? (
              <CircularProgress size={16} color="inherit" />
            ) : (
              <CloudUploadIcon />
            )
          }
          onClick={handleKeepLocal}
          disabled={busyAction !== null}
          data-testid="conflict-keep-local"
        >
          {isVi ? 'Giữ bản trên máy này' : 'Keep Local & Overwrite Cloud'}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
