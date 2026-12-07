/**
 * Gentle Backup Reminder Banner on Dashboard (Package 3)
 *
 * Appears only when the workshop has accumulated >= 3 saved quotes and hasn't
 * backed up the SQLite database in over 14 days (dismissible per session).
 */

import { useState, useEffect } from 'react';
import { Alert, Button, CircularProgress, Snackbar } from '@mui/material';
import BackupIcon from '@mui/icons-material/Backup';
import { getAppSettings } from '../../services/database';
import { getMobileSafeSnackbarProps, useResponsiveLayout } from '../../hooks/useResponsiveLayout';
import {
  backupDatabaseWithDialog,
  formatBytes,
  isBackupOverdue,
} from '../../services/databaseBackupService';

const DISMISS_SESSION_KEY = 'smartcut_backup_banner_dismissed';

export default function BackupReminderBanner({ savedQuotesCount }: { savedQuotesCount: number }) {
  const { isMobile } = useResponsiveLayout();
  const [overdue, setOverdue] = useState(false);
  const [lastBackupAt, setLastBackupAt] = useState<string>('');
  const [dismissed, setDismissed] = useState<boolean>(
    () => sessionStorage.getItem(DISMISS_SESSION_KEY) === '1'
  );
  const [backingUp, setBackingUp] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    if (dismissed || savedQuotesCount < 3) {
      setOverdue(false);
      return;
    }
    let mounted = true;
    getAppSettings()
      .then((settings) => {
        if (!mounted) return;
        const ts = settings.last_backup_at || '';
        setLastBackupAt(ts);
        setOverdue(isBackupOverdue(ts, 14));
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, [dismissed, savedQuotesCount]);

  if (!overdue || dismissed) {
    return (
      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={3500}
        onClose={() => setToast(null)}
        message={toast || ''}
        {...getMobileSafeSnackbarProps(isMobile)}
      />
    );
  }

  const handleQuickBackup = async () => {
    try {
      setBackingUp(true);
      const res = await backupDatabaseWithDialog();
      if (res) {
        setOverdue(false);
        setToast(`Đã sao lưu dữ liệu xưởng an toàn (${formatBytes(res.sizeBytes)})`);
      }
    } catch (err: any) {
      setToast(`Lỗi sao lưu: ${err?.message || String(err)}`);
    } finally {
      setBackingUp(false);
    }
  };

  const handleDismiss = () => {
    sessionStorage.setItem(DISMISS_SESSION_KEY, '1');
    setDismissed(true);
  };

  return (
    <>
      <Alert
        severity="info"
        sx={{ mb: 2 }}
        onClose={handleDismiss}
        action={
          <Button
            color="primary"
            size="small"
            variant="outlined"
            startIcon={backingUp ? <CircularProgress size={14} /> : <BackupIcon />}
            disabled={backingUp}
            onClick={handleQuickBackup}
          >
            {backingUp ? 'Đang lưu...' : 'Sao lưu ngay'}
          </Button>
        }
      >
        {lastBackupAt
          ? `Đã hơn 14 ngày từ lần sao lưu dữ liệu gần nhất (${new Date(lastBackupAt).toLocaleDateString('vi-VN')}). Nên sao lưu định kỳ kho vật tư & báo giá để tránh mất dữ liệu khi cài lại Windows.`
          : 'Bạn đã có nhiều báo giá nhưng chưa sao lưu dữ liệu xưởng lần nào. Hãy tạo 1 file backup ra USB/Google Drive để an tâm vận hành.'}
      </Alert>
      <Snackbar
        open={Boolean(toast)}
        autoHideDuration={3500}
        onClose={() => setToast(null)}
        message={toast || ''}
        {...getMobileSafeSnackbarProps(isMobile)}
      />
    </>
  );
}
