import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../../../i18n', () => ({
  useI18n: () => ({
    t: {
      license: {
        statusChecking: 'Checking license',
        statusActive: 'License active',
        statusTrial: 'Trial: {days} days',
        statusExpired: 'License expired',
        statusBlocked: 'License blocked',
        statusNotActivated: 'Activation required',
        trialBanner: 'Trial mode: {days} days left.',
        nextVerifyAt: 'Next verification: {time}',
        activate: 'Activate',
      },
    },
  }),
}));

import LicenseStatusBadge from '../LicenseStatusBadge';
import TrialBanner from '../TrialBanner';

describe('LicenseStatusBadge', () => {
  it('shows active license status', () => {
    render(<LicenseStatusBadge state={{ state: 'Active', license_key: 'SCQ-1', plan: 'subscription_1y', lease_exp: 1, license_exp: 2, next_verify_due_at: 3 }} />);
    expect(screen.getByText('License active')).toBeInTheDocument();
  });

  it('shows trial days left', () => {
    render(<TrialBanner state={{ state: 'Trial', started_at: 1, trial_end: 2, days_left: 5 }} />);
    expect(screen.getByText('Trial mode: 5 days left.')).toBeInTheDocument();
  });

  it('opens activation from trial banner', () => {
    const onActivateClick = vi.fn();
    render(<TrialBanner state={{ state: 'Trial', started_at: 1, trial_end: 2, days_left: 5 }} onActivateClick={onActivateClick} />);
    fireEvent.click(screen.getByRole('button', { name: 'Activate' }));
    expect(onActivateClick).toHaveBeenCalledTimes(1);
  });
});
