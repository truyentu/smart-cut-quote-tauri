import { Chip } from '@mui/material';
import { useI18n } from '../../i18n';
import type { LicenseState } from '../../services/licenseService';

interface LicenseStatusBadgeProps {
  state: LicenseState | null;
}

export default function LicenseStatusBadge({ state }: LicenseStatusBadgeProps) {
  const { t } = useI18n();

  if (!state) {
    return <Chip size="small" color="default" label={t.license.statusChecking} />;
  }

  if (state.state === 'Active') {
    const next = new Date(state.next_verify_due_at * 1000).toLocaleString();
    const isEarlyAccess = (state.plan || '').toLowerCase() === 'early_access';
    return (
      <Chip
        size="small"
        color="success"
        label={isEarlyAccess ? 'Trải nghiệm sớm' : t.license.statusActive}
        title={t.license.nextVerifyAt.replace('{time}', next)}
      />
    );
  }

  if (state.state === 'Trial') {
    return <Chip size="small" color="warning" label={t.license.statusTrial.replace('{days}', String(state.days_left))} />;
  }

  if (state.state === 'PendingZalo') {
    return <Chip size="small" color="warning" label="Chờ duyệt Zalo" />;
  }

  if (state.state === 'Expired') {
    return <Chip size="small" color="error" label={t.license.statusExpired} />;
  }

  if (state.state === 'Blocked') {
    return <Chip size="small" color="error" label={t.license.statusBlocked} />;
  }

  return <Chip size="small" color="error" label={t.license.statusNotActivated} />;
}
