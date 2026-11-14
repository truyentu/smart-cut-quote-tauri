import { Alert, Button } from '@mui/material';
import { useI18n } from '../../i18n';
import type { LicenseState } from '../../services/licenseService';

interface TrialBannerProps {
  state: LicenseState | null;
  onActivateClick?: () => void;
}

export default function TrialBanner({ state, onActivateClick }: TrialBannerProps) {
  const { t } = useI18n();

  if (state?.state !== 'Trial') {
    return null;
  }

  return (
    <Alert
      severity="info"
      sx={{ mb: 1 }}
      action={
        onActivateClick ? (
          <Button color="inherit" size="small" onClick={onActivateClick}>
            {t.license.activate}
          </Button>
        ) : undefined
      }
    >
      {t.license.trialBanner.replace('{days}', String(state.days_left))}
    </Alert>
  );
}
