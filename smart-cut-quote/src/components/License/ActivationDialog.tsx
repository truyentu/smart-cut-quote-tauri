import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
  Typography,
} from '@mui/material';
import { useI18n } from '../../i18n';
import { activateLicense, recheckLicense, type LicenseState } from '../../services/licenseService';

interface ActivationDialogProps {
  open: boolean;
  onActivated: (state: LicenseState) => void;
  blockingReason?: string;
  canRecheck?: boolean;
}

export default function ActivationDialog({ open, onActivated, blockingReason, canRecheck = false }: ActivationDialogProps) {
  const { t } = useI18n();
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [checking, setChecking] = useState(false);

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
      const detail = err instanceof Error ? err.message : String(err);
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

  return (
    <Dialog open={open} maxWidth="xs" fullWidth disableEscapeKeyDown>
      <DialogTitle>{t.license.activationTitle}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {canRecheck && blockingReason ? t.license.blockedNeedsOnline : t.license.activationDesc}
        </Typography>
        {canRecheck && (
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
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
        {displayedError && (
          <Alert severity="error" sx={{ mt: 2 }}>
            {displayedError}
          </Alert>
        )}
      </DialogContent>
      <DialogActions>
        <Box sx={{ flexGrow: 1 }} />
        {canRecheck && (
          <Button onClick={handleRecheck} variant="outlined" disabled={checking || loading}>
            {checking ? t.license.checking : t.license.recheck}
          </Button>
        )}
        <Button onClick={handleActivate} variant="contained" disabled={loading}>
          {loading ? t.license.activating : t.license.activate}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
